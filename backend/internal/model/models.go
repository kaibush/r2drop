package model

import "time"

type User struct {
	ID           string    `json:"id"`
	Username     string    `json:"username"`
	DisplayName  string    `json:"display_name"`
	PasswordHash string    `json:"-"`
	Role         string    `json:"role"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type Album struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Color       string    `json:"color"`
	ImageCount  int       `json:"image_count"`
	CoverURL    string    `json:"cover_url,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type Image struct {
	ID           string    `json:"id"`
	Key          string    `json:"key"`
	Filename     string    `json:"filename"`
	OriginalName string    `json:"original_name"`
	MimeType     string    `json:"mime_type"`
	Extension    string    `json:"extension"`
	Size         int64     `json:"size"`
	Width        int       `json:"width"`
	Height       int       `json:"height"`
	SHA256       string    `json:"sha256"`
	AlbumID      string    `json:"album_id"`
	Tags         []string  `json:"tags"`
	Starred      bool      `json:"starred"`
	PublicURL    string    `json:"public_url"`
	ProxyURL     string    `json:"proxy_url"`
	DownloadURL  string    `json:"download_url"`
	UploadedBy   string    `json:"uploaded_by"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type APIToken struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Prefix     string     `json:"prefix"`
	TokenHash  string     `json:"-"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
}

type R2Settings struct {
	AccountID          string `json:"account_id"`
	AccessKeyID        string `json:"access_key_id"`
	SecretAccessKey    string `json:"secret_access_key,omitempty"`
	HasSecretAccessKey bool   `json:"has_secret_access_key"`
	Bucket             string `json:"bucket"`
	PublicURL          string `json:"public_url"`
	Endpoint           string `json:"endpoint"`
	PathTemplate       string `json:"path_template"`
	ForcePathStyle     bool   `json:"force_path_style"`
	Configured         bool   `json:"configured"`
}

type AppSettings struct {
	SiteTitle      string     `json:"site_title"`
	MaxUploadMB    int        `json:"max_upload_mb"`
	DefaultCopyFmt string     `json:"default_copy_format"`
	R2             R2Settings `json:"r2"`
}

type GalleryStats struct {
	TotalImages   int            `json:"total_images"`
	TotalSize     int64          `json:"total_size"`
	StarredCount  int            `json:"starred_count"`
	MonthUploads  int            `json:"month_uploads"`
	AlbumCount    int            `json:"album_count"`
	FormatCounts  map[string]int `json:"format_counts"`
	R2Configured  bool           `json:"r2_configured"`
}
