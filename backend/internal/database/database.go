package database

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/kaibush/r2drop/internal/model"
	_ "modernc.org/sqlite"
)

var ErrNotFound = errors.New("record not found")
var ErrAlreadyInitialized = errors.New("admin already initialized")

type DB struct {
	sql *sql.DB
}

func Open(dataDir string) (*DB, error) {
	dbPath := filepath.Join(dataDir, "r2drop.db")
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)", dbPath)
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// SQLite works best with a single writer connection pool for concurrency predictability in WAL mode.
	conn.SetMaxOpenConns(1)
	conn.SetMaxIdleConns(1)

	if err := conn.Ping(); err != nil {
		_ = conn.Close()
		return nil, err
	}

	db := &DB{sql: conn}
	if err := db.migrate(); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return db, nil
}

func (d *DB) Close() error {
	return d.sql.Close()
}

func (d *DB) migrate() error {
	schema := `
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	username TEXT NOT NULL UNIQUE COLLATE NOCASE,
	display_name TEXT NOT NULL DEFAULT '',
	password_hash TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT 'admin',
	created_at DATETIME NOT NULL,
	updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL,
	updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS albums (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL UNIQUE COLLATE NOCASE,
	description TEXT NOT NULL DEFAULT '',
	color TEXT NOT NULL DEFAULT '#F97316',
	created_at DATETIME NOT NULL,
	updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
	id TEXT PRIMARY KEY,
	object_key TEXT NOT NULL UNIQUE,
	filename TEXT NOT NULL,
	original_name TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	extension TEXT NOT NULL,
	size INTEGER NOT NULL,
	width INTEGER NOT NULL DEFAULT 0,
	height INTEGER NOT NULL DEFAULT 0,
	sha256 TEXT NOT NULL DEFAULT '',
	album_id TEXT NOT NULL DEFAULT '',
	tags_json TEXT NOT NULL DEFAULT '[]',
	starred INTEGER NOT NULL DEFAULT 0,
	uploaded_by TEXT NOT NULL DEFAULT '',
	created_at DATETIME NOT NULL,
	updated_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_images_created_at ON images(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_images_album_id ON images(album_id);
CREATE INDEX IF NOT EXISTS idx_images_starred ON images(starred);
CREATE INDEX IF NOT EXISTS idx_images_extension ON images(extension);

CREATE TABLE IF NOT EXISTS api_tokens (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	name TEXT NOT NULL,
	prefix TEXT NOT NULL,
	token_hash TEXT NOT NULL UNIQUE,
	last_used_at DATETIME,
	created_at DATETIME NOT NULL,
	FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
`
	_, err := d.sql.Exec(schema)
	return err
}

// --- Users ---

func (d *DB) CountUsers() (int, error) {
	var count int
	err := d.sql.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count)
	return count, err
}

// CreateInitialAdmin atomically ensures only the very first admin account can be created via setup.
func (d *DB) CreateInitialAdmin(u *model.User) error {
	tx, err := d.sql.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var count int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return ErrAlreadyInitialized
	}

	_, err = tx.Exec(
		`INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		u.ID, u.Username, u.DisplayName, u.PasswordHash, u.Role, u.CreatedAt.UTC(), u.UpdatedAt.UTC(),
	)
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (d *DB) GetUserByUsername(username string) (*model.User, error) {
	u := &model.User{}
	err := d.sql.QueryRow(
		`SELECT id, username, display_name, password_hash, role, created_at, updated_at
		 FROM users WHERE username = ?`, username,
	).Scan(&u.ID, &u.Username, &u.DisplayName, &u.PasswordHash, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return u, err
}

func (d *DB) GetUserByID(id string) (*model.User, error) {
	u := &model.User{}
	err := d.sql.QueryRow(
		`SELECT id, username, display_name, password_hash, role, created_at, updated_at
		 FROM users WHERE id = ?`, id,
	).Scan(&u.ID, &u.Username, &u.DisplayName, &u.PasswordHash, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return u, err
}

func (d *DB) UpdateUserPassword(userID, passwordHash string) error {
	res, err := d.sql.Exec(
		`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`,
		passwordHash, time.Now().UTC(), userID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (d *DB) UpdateUserProfile(userID, displayName string) error {
	_, err := d.sql.Exec(
		`UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?`,
		displayName, time.Now().UTC(), userID,
	)
	return err
}

// --- Settings ---

func (d *DB) GetSetting(key string) (string, error) {
	var val string
	err := d.sql.QueryRow(`SELECT value FROM settings WHERE key = ?`, key).Scan(&val)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return val, err
}

func (d *DB) GetAllSettings() (map[string]string, error) {
	rows, err := d.sql.Query(`SELECT key, value FROM settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	res := make(map[string]string)
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		res[k] = v
	}
	return res, rows.Err()
}

func (d *DB) SetSettings(kv map[string]string) error {
	tx, err := d.sql.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	now := time.Now().UTC()
	for k, v := range kv {
		_, err := tx.Exec(
			`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
			k, v, now,
		)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

// --- Albums ---

func (d *DB) CreateAlbum(a *model.Album) error {
	_, err := d.sql.Exec(
		`INSERT INTO albums (id, name, description, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
		a.ID, a.Name, a.Description, a.Color, a.CreatedAt.UTC(), a.UpdatedAt.UTC(),
	)
	return err
}

func (d *DB) ListAlbums() ([]model.Album, error) {
	rows, err := d.sql.Query(`
		SELECT a.id, a.name, a.description, a.color, a.created_at, a.updated_at,
		       COUNT(i.id) as img_count,
		       COALESCE((SELECT i2.id FROM images i2 WHERE i2.album_id = a.id ORDER BY i2.created_at DESC LIMIT 1), '') as cover_id
		FROM albums a
		LEFT JOIN images i ON i.album_id = a.id
		GROUP BY a.id
		ORDER BY a.created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var albums []model.Album
	for rows.Next() {
		var a model.Album
		var coverID string
		if err := rows.Scan(&a.ID, &a.Name, &a.Description, &a.Color, &a.CreatedAt, &a.UpdatedAt, &a.ImageCount, &coverID); err != nil {
			return nil, err
		}
		if coverID != "" {
			a.CoverURL = "/api/v1/images/" + coverID + "/raw"
		}
		albums = append(albums, a)
	}
	if albums == nil {
		albums = []model.Album{}
	}
	return albums, rows.Err()
}

func (d *DB) UpdateAlbum(id, name, description, color string) error {
	res, err := d.sql.Exec(
		`UPDATE albums SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ?`,
		name, description, color, time.Now().UTC(), id,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (d *DB) DeleteAlbum(id string) error {
	tx, err := d.sql.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(`UPDATE images SET album_id = '' WHERE album_id = ?`, id); err != nil {
		return err
	}
	res, err := tx.Exec(`DELETE FROM albums WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return tx.Commit()
}

// --- Images ---

type ImageFilter struct {
	Query       string
	AlbumID     string
	Format      string
	StarredOnly bool
	SortBy      string // newest, oldest, size_desc, size_asc, name
	Page        int
	PageSize    int
}

func (d *DB) CreateImage(img *model.Image) error {
	tagsBytes, _ := json.Marshal(img.Tags)
	starredInt := 0
	if img.Starred {
		starredInt = 1
	}
	_, err := d.sql.Exec(`
		INSERT INTO images (id, object_key, filename, original_name, mime_type, extension, size, width, height, sha256, album_id, tags_json, starred, uploaded_by, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		img.ID, img.Key, img.Filename, img.OriginalName, img.MimeType, img.Extension,
		img.Size, img.Width, img.Height, img.SHA256, img.AlbumID, string(tagsBytes),
		starredInt, img.UploadedBy, img.CreatedAt.UTC(), img.UpdatedAt.UTC(),
	)
	return err
}

func (d *DB) GetImageByID(id string) (*model.Image, error) {
	row := d.sql.QueryRow(`
		SELECT id, object_key, filename, original_name, mime_type, extension, size, width, height,
		       sha256, album_id, tags_json, starred, uploaded_by, created_at, updated_at
		FROM images WHERE id = ?`, id)
	return scanImage(row)
}

func (d *DB) GetImagesByIDs(ids []string) ([]model.Image, error) {
	if len(ids) == 0 {
		return []model.Image{}, nil
	}
	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}
	query := fmt.Sprintf(`
		SELECT id, object_key, filename, original_name, mime_type, extension, size, width, height,
		       sha256, album_id, tags_json, starred, uploaded_by, created_at, updated_at
		FROM images WHERE id IN (%s)`, strings.Join(placeholders, ","))
	rows, err := d.sql.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var imgs []model.Image
	for rows.Next() {
		img, err := scanImage(rows)
		if err != nil {
			return nil, err
		}
		imgs = append(imgs, *img)
	}
	return imgs, rows.Err()
}

func (d *DB) ListImages(f ImageFilter) ([]model.Image, int, error) {
	if f.Page < 1 {
		f.Page = 1
	}
	if f.PageSize < 1 || f.PageSize > 200 {
		f.PageSize = 40
	}

	var where []string
	var args []any

	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + q + "%"
		where = append(where, `(filename LIKE ? OR original_name LIKE ? OR tags_json LIKE ? OR object_key LIKE ?)`)
		args = append(args, like, like, like, like)
	}
	if f.AlbumID != "" {
		if f.AlbumID == "uncategorized" {
			where = append(where, `album_id = ''`)
		} else {
			where = append(where, `album_id = ?`)
			args = append(args, f.AlbumID)
		}
	}
	if f.Format != "" && f.Format != "all" {
		fmtNorm := strings.ToLower(strings.TrimPrefix(f.Format, "."))
		switch fmtNorm {
		case "image":
			where = append(where, `LOWER(extension) IN ('png','jpg','jpeg','webp','gif','avif','svg','ico','bmp')`)
		case "html":
			where = append(where, `LOWER(extension) IN ('html','htm')`)
		case "video":
			where = append(where, `LOWER(extension) IN ('mp4','webm','mov','mkv','m4v')`)
		case "audio":
			where = append(where, `LOWER(extension) IN ('mp3','wav','ogg','flac','m4a','aac')`)
		case "document":
			where = append(where, `LOWER(extension) IN ('pdf','md','txt','json','xml','yaml','yml','csv','doc','docx','xls','xlsx','ppt','pptx','epub','css','js','mjs','cjs','ts','tsx','jsx','py','go','rs','java','c','cpp','sh','sql','toml','ini','log')`)
		case "archive":
			where = append(where, `LOWER(extension) IN ('zip','tar','gz','tgz','7z','rar','bz2','xz')`)
		case "other":
			where = append(where, `LOWER(extension) NOT IN ('png','jpg','jpeg','webp','gif','avif','svg','ico','bmp')`)
		case "jpg", "jpeg":
			where = append(where, `LOWER(extension) IN ('jpg','jpeg')`)
		default:
			where = append(where, `LOWER(extension) = ?`)
			args = append(args, fmtNorm)
		}
	}
	if f.StarredOnly {
		where = append(where, `starred = 1`)
	}

	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}

	var total int
	if err := d.sql.QueryRow(`SELECT COUNT(*) FROM images`+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	orderBy := "created_at DESC"
	switch f.SortBy {
	case "oldest":
		orderBy = "created_at ASC"
	case "size_desc":
		orderBy = "size DESC, created_at DESC"
	case "size_asc":
		orderBy = "size ASC, created_at DESC"
	case "name":
		orderBy = "filename COLLATE NOCASE ASC, created_at DESC"
	}

	offset := (f.Page - 1) * f.PageSize
	listArgs := append(append([]any{}, args...), f.PageSize, offset)
	rows, err := d.sql.Query(`
		SELECT id, object_key, filename, original_name, mime_type, extension, size, width, height,
		       sha256, album_id, tags_json, starred, uploaded_by, created_at, updated_at
		FROM images`+whereSQL+` ORDER BY `+orderBy+` LIMIT ? OFFSET ?`, listArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var imgs []model.Image
	for rows.Next() {
		img, err := scanImage(rows)
		if err != nil {
			return nil, 0, err
		}
		imgs = append(imgs, *img)
	}
	if imgs == nil {
		imgs = []model.Image{}
	}
	return imgs, total, rows.Err()
}

func (d *DB) UpdateImage(id string, filename *string, albumID *string, tags []string, updateTags bool, starred *bool) (*model.Image, error) {
	img, err := d.GetImageByID(id)
	if err != nil {
		return nil, err
	}
	if filename != nil && strings.TrimSpace(*filename) != "" {
		img.Filename = strings.TrimSpace(*filename)
	}
	if albumID != nil {
		img.AlbumID = *albumID
	}
	if updateTags {
		img.Tags = tags
	}
	if starred != nil {
		img.Starred = *starred
	}
	img.UpdatedAt = time.Now().UTC()

	tagsBytes, _ := json.Marshal(img.Tags)
	starredInt := 0
	if img.Starred {
		starredInt = 1
	}

	_, err = d.sql.Exec(`
		UPDATE images SET filename = ?, album_id = ?, tags_json = ?, starred = ?, updated_at = ?
		WHERE id = ?`,
		img.Filename, img.AlbumID, string(tagsBytes), starredInt, img.UpdatedAt, id,
	)
	if err != nil {
		return nil, err
	}
	return img, nil
}

func (d *DB) BatchUpdateAlbum(ids []string, albumID string) error {
	if len(ids) == 0 {
		return nil
	}
	placeholders := make([]string, len(ids))
	args := []any{albumID, time.Now().UTC()}
	for i, id := range ids {
		placeholders[i] = "?"
		args = append(args, id)
	}
	_, err := d.sql.Exec(
		fmt.Sprintf(`UPDATE images SET album_id = ?, updated_at = ? WHERE id IN (%s)`, strings.Join(placeholders, ",")),
		args...,
	)
	return err
}

func (d *DB) DeleteImage(id string) error {
	res, err := d.sql.Exec(`DELETE FROM images WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (d *DB) DeleteImages(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}
	_, err := d.sql.Exec(fmt.Sprintf(`DELETE FROM images WHERE id IN (%s)`, strings.Join(placeholders, ",")), args...)
	return err
}

func (d *DB) GetStats() (*model.GalleryStats, error) {
	stats := &model.GalleryStats{
		FormatCounts: make(map[string]int),
	}

	err := d.sql.QueryRow(`
		SELECT COUNT(*), COALESCE(SUM(size), 0), COALESCE(SUM(CASE WHEN starred = 1 THEN 1 ELSE 0 END), 0)
		FROM images
	`).Scan(&stats.TotalImages, &stats.TotalSize, &stats.StarredCount)
	if err != nil {
		return nil, err
	}

	monthStart := time.Now().UTC().Truncate(24 * time.Hour)
	monthStart = time.Date(monthStart.Year(), monthStart.Month(), 1, 0, 0, 0, 0, time.UTC)
	if err := d.sql.QueryRow(`SELECT COUNT(*) FROM images WHERE created_at >= ?`, monthStart).Scan(&stats.MonthUploads); err != nil {
		return nil, err
	}
	if err := d.sql.QueryRow(`SELECT COUNT(*) FROM albums`).Scan(&stats.AlbumCount); err != nil {
		return nil, err
	}

	rows, err := d.sql.Query(`SELECT LOWER(extension), COUNT(*) FROM images GROUP BY LOWER(extension)`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var ext string
		var cnt int
		if err := rows.Scan(&ext, &cnt); err != nil {
			return nil, err
		}
		if ext == "jpeg" {
			ext = "jpg"
		}
		stats.FormatCounts[ext] += cnt
	}
	return stats, rows.Err()
}

// --- API Tokens ---

func (d *DB) CreateAPIToken(userID string, t *model.APIToken) error {
	_, err := d.sql.Exec(
		`INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		t.ID, userID, t.Name, t.Prefix, t.TokenHash, t.CreatedAt.UTC(),
	)
	return err
}

func (d *DB) ListAPITokens(userID string) ([]model.APIToken, error) {
	rows, err := d.sql.Query(
		`SELECT id, name, prefix, last_used_at, created_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tokens []model.APIToken
	for rows.Next() {
		var t model.APIToken
		var lastUsed sql.NullTime
		if err := rows.Scan(&t.ID, &t.Name, &t.Prefix, &lastUsed, &t.CreatedAt); err != nil {
			return nil, err
		}
		if lastUsed.Valid {
			tm := lastUsed.Time
			t.LastUsedAt = &tm
		}
		tokens = append(tokens, t)
	}
	if tokens == nil {
		tokens = []model.APIToken{}
	}
	return tokens, rows.Err()
}

func (d *DB) LookupAPIToken(tokenHash string) (*model.User, string, error) {
	var tokenID string
	u := &model.User{}
	err := d.sql.QueryRow(`
		SELECT t.id, u.id, u.username, u.display_name, u.password_hash, u.role, u.created_at, u.updated_at
		FROM api_tokens t
		JOIN users u ON u.id = t.user_id
		WHERE t.token_hash = ?`, tokenHash,
	).Scan(&tokenID, &u.ID, &u.Username, &u.DisplayName, &u.PasswordHash, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", ErrNotFound
	}
	if err != nil {
		return nil, "", err
	}
	_, _ = d.sql.Exec(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`, time.Now().UTC(), tokenID)
	return u, tokenID, nil
}

func (d *DB) DeleteAPIToken(userID, tokenID string) error {
	res, err := d.sql.Exec(`DELETE FROM api_tokens WHERE id = ? AND user_id = ?`, tokenID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

type scanner interface {
	Scan(dest ...any) error
}

func scanImage(s scanner) (*model.Image, error) {
	img := &model.Image{}
	var tagsJSON string
	var starredInt int
	err := s.Scan(
		&img.ID, &img.Key, &img.Filename, &img.OriginalName, &img.MimeType, &img.Extension,
		&img.Size, &img.Width, &img.Height, &img.SHA256, &img.AlbumID, &tagsJSON,
		&starredInt, &img.UploadedBy, &img.CreatedAt, &img.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	img.Starred = starredInt == 1
	if err := json.Unmarshal([]byte(tagsJSON), &img.Tags); err != nil || img.Tags == nil {
		img.Tags = []string{}
	}
	return img, nil
}
