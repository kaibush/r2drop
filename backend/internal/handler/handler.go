package handler

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/kaibush/r2drop/internal/config"
	"github.com/kaibush/r2drop/internal/crypto"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/model"
	"github.com/kaibush/r2drop/internal/ratelimit"
	"github.com/kaibush/r2drop/internal/storage"
)

var safeBasePathRe = regexp.MustCompile(`^(/[a-zA-Z0-9._-]+)+$`)

const AppVersion = "1.0.0"

// Handler aggregates dependencies shared across HTTP handlers.
type Handler struct {
	Cfg        *config.Config
	DB         *database.DB
	Storage    *storage.Manager
	LoginGuard *ratelimit.LoginGuard
	SetupGuard *ratelimit.SlidingWindow
}

func New(cfg *config.Config, db *database.DB, store *storage.Manager, loginGuard *ratelimit.LoginGuard, setupGuard *ratelimit.SlidingWindow) *Handler {
	return &Handler{
		Cfg:        cfg,
		DB:         db,
		Storage:    store,
		LoginGuard: loginGuard,
		SetupGuard: setupGuard,
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}

// LoadAppSettings reads persisted settings from SQLite and decrypts the R2 secret key.
func (h *Handler) LoadAppSettings(includeSecret bool) (model.AppSettings, error) {
	raw, err := h.DB.GetAllSettings()
	if err != nil {
		return model.AppSettings{}, err
	}

	siteTitle := raw["site_title"]
	if siteTitle == "" {
		siteTitle = "R2Drop"
	}

	maxUploadMB := int(h.Cfg.MaxUploadBytes / (1024 * 1024))
	if v, err := strconv.Atoi(raw["max_upload_mb"]); err == nil && v > 0 && v <= 500 {
		maxUploadMB = v
	}

	defaultFmt := raw["default_copy_format"]
	if defaultFmt == "" {
		defaultFmt = "url"
	}

	r2 := model.R2Settings{
		AccountID:      raw["r2_account_id"],
		AccessKeyID:    raw["r2_access_key_id"],
		Bucket:         raw["r2_bucket"],
		PublicURL:      strings.TrimRight(raw["r2_public_url"], "/"),
		Endpoint:       strings.TrimRight(raw["r2_endpoint"], "/"),
		PathTemplate:   raw["r2_path_template"],
		ForcePathStyle: raw["r2_force_path_style"] == "true",
	}
	if r2.PathTemplate == "" {
		r2.PathTemplate = "{yyyy}/{mm}/{shortid}-{filename}.{ext}"
	}

	if enc := raw["r2_secret_access_key_enc"]; enc != "" {
		r2.HasSecretAccessKey = true
		if includeSecret {
			plain, err := crypto.DecryptString(h.Cfg.SecretKey, enc)
			if err == nil {
				r2.SecretAccessKey = plain
			}
		}
	}

	r2.Configured = (r2.AccountID != "" || r2.Endpoint != "") && r2.AccessKeyID != "" && r2.HasSecretAccessKey && r2.Bucket != ""

	return model.AppSettings{
		SiteTitle:      siteTitle,
		MaxUploadMB:    maxUploadMB,
		DefaultCopyFmt: defaultFmt,
		R2:             r2,
	}, nil
}

// SaveR2Settings persists R2 fields to SQLite and reloads the live storage manager.
func (h *Handler) SaveR2Settings(r2 model.R2Settings) error {
	existing, err := h.LoadAppSettings(true)
	if err != nil {
		return err
	}

	secretToUse := strings.TrimSpace(r2.SecretAccessKey)
	if secretToUse == "" {
		secretToUse = existing.R2.SecretAccessKey
	}

	encSecret, err := crypto.EncryptString(h.Cfg.SecretKey, secretToUse)
	if err != nil {
		return err
	}

	pathTpl := strings.TrimSpace(r2.PathTemplate)
	if pathTpl == "" {
		pathTpl = "{yyyy}/{mm}/{shortid}-{filename}.{ext}"
	}

	forcePath := "false"
	if r2.ForcePathStyle {
		forcePath = "true"
	}

	kv := map[string]string{
		"r2_account_id":            strings.TrimSpace(r2.AccountID),
		"r2_access_key_id":         strings.TrimSpace(r2.AccessKeyID),
		"r2_secret_access_key_enc": encSecret,
		"r2_bucket":                strings.TrimSpace(r2.Bucket),
		"r2_public_url":            strings.TrimRight(strings.TrimSpace(r2.PublicURL), "/"),
		"r2_endpoint":              strings.TrimRight(strings.TrimSpace(r2.Endpoint), "/"),
		"r2_path_template":         pathTpl,
		"r2_force_path_style":      forcePath,
	}
	if err := h.DB.SetSettings(kv); err != nil {
		return err
	}

	r2.SecretAccessKey = secretToUse
	r2.PathTemplate = pathTpl
	return h.Storage.Configure(r2)
}

// ResolveBasePath determines the active subpath prefix (e.g. "/r2") from X-Forwarded-Prefix or R2DROP_BASE_PATH.
func ResolveBasePath(r *http.Request, cfg *config.Config) string {
	if cfg.TrustProxy {
		if hdr := config.NormalizeBasePath(r.Header.Get("X-Forwarded-Prefix")); hdr != "" && safeBasePathRe.MatchString(hdr) {
			return hdr
		}
	}
	if cfg.BasePath != "" && safeBasePathRe.MatchString(cfg.BasePath) {
		return cfg.BasePath
	}
	return ""
}

func (h *Handler) basePath(r *http.Request) string {
	return ResolveBasePath(r, h.Cfg)
}

func (h *Handler) enrichImageURLs(r *http.Request, img *model.Image) {
	base := h.basePath(r)
	img.ProxyURL = base + "/i/" + img.ID
	img.DownloadURL = base + "/api/v1/images/" + img.ID + "/download"

	if cdnURL := h.Storage.PublicURL(img.Key); cdnURL != "" {
		img.PublicURL = cdnURL
		return
	}
	img.PublicURL = requestOrigin(r, h.Cfg.TrustProxy) + img.ProxyURL
}

func requestOrigin(r *http.Request, trustProxy bool) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if trustProxy {
		if proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")); proto != "" {
			scheme = proto
		}
	}
	host := r.Host
	if trustProxy {
		if fh := strings.TrimSpace(r.Header.Get("X-Forwarded-Host")); fh != "" {
			host = fh
		}
	}
	if host == "" {
		return ""
	}
	return scheme + "://" + host
}

func (h *Handler) Health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":        "ok",
		"version":       AppVersion,
		"r2_configured": h.Storage.IsConfigured(),
	})
}
