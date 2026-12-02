package handler

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/kaibush/r2drop/internal/crypto"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/middleware"
	"github.com/kaibush/r2drop/internal/model"
	"github.com/kaibush/r2drop/internal/storage"
)

// --- Albums ---

type albumRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Color       string `json:"color"`
}

func (h *Handler) ListAlbums(w http.ResponseWriter, r *http.Request) {
	albums, err := h.DB.ListAlbums()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list albums")
		return
	}
	if base := h.basePath(r); base != "" {
		for i := range albums {
			if albums[i].CoverURL != "" && strings.HasPrefix(albums[i].CoverURL, "/") {
				albums[i].CoverURL = base + albums[i].CoverURL
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"albums": albums})
}

func (h *Handler) CreateAlbum(w http.ResponseWriter, r *http.Request) {
	var req albumRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 48 {
		writeError(w, http.StatusBadRequest, "album name must be 1-48 characters")
		return
	}
	color := strings.TrimSpace(req.Color)
	if color == "" {
		color = "#F97316"
	}

	now := time.Now().UTC()
	album := &model.Album{
		ID:          uuid.NewString(),
		Name:        req.Name,
		Description: strings.TrimSpace(req.Description),
		Color:       color,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := h.DB.CreateAlbum(album); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "an album with this name already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create album")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"album": album})
}

func (h *Handler) UpdateAlbum(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req albumRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 48 {
		writeError(w, http.StatusBadRequest, "album name must be 1-48 characters")
		return
	}
	color := strings.TrimSpace(req.Color)
	if color == "" {
		color = "#F97316"
	}

	if err := h.DB.UpdateAlbum(id, req.Name, strings.TrimSpace(req.Description), color); err != nil {
		if errors.Is(err, database.ErrNotFound) {
			writeError(w, http.StatusNotFound, "album not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to update album")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) DeleteAlbum(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.DB.DeleteAlbum(id); err != nil {
		if errors.Is(err, database.ErrNotFound) {
			writeError(w, http.StatusNotFound, "album not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to delete album")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// --- Settings ---

func (h *Handler) GetSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := h.LoadAppSettings(false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load settings")
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (h *Handler) UpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req model.AppSettings
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	kv := make(map[string]string)
	if title := strings.TrimSpace(req.SiteTitle); title != "" {
		kv["site_title"] = title
	}
	if req.MaxUploadMB >= 1 && req.MaxUploadMB <= 200 {
		kv["max_upload_mb"] = strconv.Itoa(req.MaxUploadMB)
	}
	switch req.DefaultCopyFmt {
	case "url", "markdown", "html", "bbcode":
		kv["default_copy_format"] = req.DefaultCopyFmt
	}
	if len(kv) > 0 {
		if err := h.DB.SetSettings(kv); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to save general settings")
			return
		}
	}

	if err := h.SaveR2Settings(req.R2); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to configure R2 storage: "+err.Error())
		return
	}

	updated, err := h.LoadAppSettings(false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reload settings")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h *Handler) TestR2Connection(w http.ResponseWriter, r *http.Request) {
	var req model.R2Settings
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	if strings.TrimSpace(req.SecretAccessKey) == "" {
		if existing, err := h.LoadAppSettings(true); err == nil {
			req.SecretAccessKey = existing.R2.SecretAccessKey
		}
	}

	res := storage.TestConnection(r.Context(), req)
	status := http.StatusOK
	if !res.OK {
		status = http.StatusBadRequest
	}
	writeJSON(w, status, res)
}

// --- API Tokens ---

type createTokenRequest struct {
	Name string `json:"name"`
}

func (h *Handler) ListAPITokens(w http.ResponseWriter, r *http.Request) {
	user := middleware.UserFromContext(r.Context())
	tokens, err := h.DB.ListAPITokens(user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list API tokens")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tokens": tokens})
}

func (h *Handler) CreateAPIToken(w http.ResponseWriter, r *http.Request) {
	user := middleware.UserFromContext(r.Context())
	var req createTokenRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || len(name) > 64 {
		writeError(w, http.StatusBadRequest, "token name must be 1-64 characters")
		return
	}

	rawToken, prefix, hash, err := crypto.GenerateAPIToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate API token")
		return
	}

	token := &model.APIToken{
		ID:        uuid.NewString(),
		Name:      name,
		Prefix:    prefix,
		TokenHash: hash,
		CreatedAt: time.Now().UTC(),
	}
	if err := h.DB.CreateAPIToken(user.ID, token); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to persist API token")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"token":     token,
		"raw_token": rawToken,
	})
}

func (h *Handler) DeleteAPIToken(w http.ResponseWriter, r *http.Request) {
	user := middleware.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if err := h.DB.DeleteAPIToken(user.ID, id); err != nil {
		if errors.Is(err, database.ErrNotFound) {
			writeError(w, http.StatusNotFound, "API token not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to revoke API token")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
