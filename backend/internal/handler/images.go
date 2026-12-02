package handler

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/middleware"
	"github.com/kaibush/r2drop/internal/model"
	"github.com/kaibush/r2drop/internal/service"
	"github.com/kaibush/r2drop/internal/storage"
)

func (h *Handler) ListImages(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	pageSize, _ := strconv.Atoi(q.Get("page_size"))

	filter := database.ImageFilter{
		Query:       q.Get("q"),
		AlbumID:     q.Get("album_id"),
		Format:      q.Get("format"),
		StarredOnly: q.Get("starred") == "true" || q.Get("starred") == "1",
		SortBy:      q.Get("sort"),
		Page:        page,
		PageSize:    pageSize,
	}

	images, total, err := h.DB.ListImages(filter)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load images")
		return
	}
	for i := range images {
		h.enrichImageURLs(r, &images[i])
	}

	if filter.Page < 1 {
		filter.Page = 1
	}
	if filter.PageSize < 1 || filter.PageSize > 200 {
		filter.PageSize = 40
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"images":    images,
		"total":     total,
		"page":      filter.Page,
		"page_size": filter.PageSize,
		"has_more":  filter.Page*filter.PageSize < total,
	})
}

func (h *Handler) UploadImages(w http.ResponseWriter, r *http.Request) {
	if !h.Storage.IsConfigured() {
		writeError(w, http.StatusPreconditionFailed, "Cloudflare R2 is not configured yet; please configure R2 in Settings first")
		return
	}

	appSettings, err := h.LoadAppSettings(false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load settings")
		return
	}
	maxBytes := int64(appSettings.MaxUploadMB) * 1024 * 1024
	if maxBytes <= 0 {
		maxBytes = h.Cfg.MaxUploadBytes
	}

	// Allow multipart form up to maxBytes * 10 for batch uploads, individual file still validated against maxBytes
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes*10+4<<20)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "upload payload too large or malformed multipart form")
		return
	}
	defer func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}()

	var fileHeaders []*multipart.FileHeader
	if r.MultipartForm != nil {
		fileHeaders = append(fileHeaders, r.MultipartForm.File["file"]...)
		fileHeaders = append(fileHeaders, r.MultipartForm.File["files"]...)
	}
	if len(fileHeaders) == 0 {
		writeError(w, http.StatusBadRequest, "no file provided (use field name 'file' or 'files')")
		return
	}

	albumID := strings.TrimSpace(r.FormValue("album_id"))
	customName := strings.TrimSpace(r.FormValue("filename"))
	tags := parseTags(r.FormValue("tags"))
	user := middleware.UserFromContext(r.Context())

	uploaded := make([]model.Image, 0, len(fileHeaders))
	for idx, fh := range fileHeaders {
		f, err := fh.Open()
		if err != nil {
			writeError(w, http.StatusBadRequest, "failed to read uploaded file: "+err.Error())
			return
		}
		data, readErr := io.ReadAll(io.LimitReader(f, maxBytes+1))
		_ = f.Close()
		if readErr != nil {
			writeError(w, http.StatusBadRequest, "failed to read file bytes")
			return
		}
		if int64(len(data)) > maxBytes {
			writeError(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("file %q exceeds %d MB limit", fh.Filename, appSettings.MaxUploadMB))
			return
		}

		meta, err := service.InspectImage(data, fh.Filename, maxBytes)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}

		origName := fh.Filename
		if customName != "" && len(fileHeaders) == 1 && idx == 0 {
			origName = customName
		}
		displayName := service.CleanDisplayName(origName, meta.Extension)
		objectKey := service.BuildObjectKey(appSettings.R2.PathTemplate, displayName, meta.Extension)

		if err := h.Storage.PutObject(r.Context(), objectKey, bytes.NewReader(data), meta.Size, meta.MimeType); err != nil {
			if errors.Is(err, storage.ErrNotConfigured) {
				writeError(w, http.StatusPreconditionFailed, err.Error())
				return
			}
			// Use 422 instead of 502 so reverse proxies / Cloudflare CDN pass our JSON error message intact.
			writeError(w, http.StatusUnprocessableEntity, "Cloudflare R2 upload failed: "+err.Error())
			return
		}

		now := time.Now().UTC()
		img := model.Image{
			ID:           uuid.NewString(),
			Key:          objectKey,
			Filename:     displayName,
			OriginalName: fh.Filename,
			MimeType:     meta.MimeType,
			Extension:    meta.Extension,
			Size:         meta.Size,
			Width:        meta.Width,
			Height:       meta.Height,
			SHA256:       meta.SHA256,
			AlbumID:      albumID,
			Tags:         tags,
			Starred:      false,
			UploadedBy:   user.ID,
			CreatedAt:    now,
			UpdatedAt:    now,
		}

		if err := h.DB.CreateImage(&img); err != nil {
			// Roll back R2 object if metadata persistence fails
			_ = h.Storage.DeleteObject(r.Context(), objectKey)
			writeError(w, http.StatusInternalServerError, "failed to save image metadata")
			return
		}

		h.enrichImageURLs(r, &img)
		uploaded = append(uploaded, img)
	}

	resp := map[string]any{
		"images": uploaded,
	}
	if len(uploaded) == 1 {
		resp["image"] = uploaded[0]
		resp["url"] = uploaded[0].PublicURL
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (h *Handler) GetImage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	img, err := h.DB.GetImageByID(id)
	if errors.Is(err, database.ErrNotFound) {
		writeError(w, http.StatusNotFound, "image not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to fetch image")
		return
	}
	h.enrichImageURLs(r, img)
	writeJSON(w, http.StatusOK, map[string]any{"image": img})
}

type updateImageRequest struct {
	Filename *string  `json:"filename"`
	AlbumID  *string  `json:"album_id"`
	Tags     []string `json:"tags"`
	Starred  *bool    `json:"starred"`
}

func (h *Handler) UpdateImage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	rawBytes, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "failed to read request body")
		return
	}

	var rawMap map[string]json.RawMessage
	if err := json.Unmarshal(rawBytes, &rawMap); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	var req updateImageRequest
	if err := json.Unmarshal(rawBytes, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid update fields")
		return
	}

	_, hasTags := rawMap["tags"]
	if hasTags && req.Tags == nil {
		req.Tags = []string{}
	}
	if hasTags {
		cleaned := make([]string, 0, len(req.Tags))
		seen := make(map[string]bool)
		for _, t := range req.Tags {
			t = strings.TrimSpace(t)
			if t != "" && !seen[strings.ToLower(t)] {
				seen[strings.ToLower(t)] = true
				cleaned = append(cleaned, t)
			}
		}
		req.Tags = cleaned
	}

	img, err := h.DB.UpdateImage(id, req.Filename, req.AlbumID, req.Tags, hasTags, req.Starred)
	if errors.Is(err, database.ErrNotFound) {
		writeError(w, http.StatusNotFound, "image not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update image")
		return
	}
	h.enrichImageURLs(r, img)
	writeJSON(w, http.StatusOK, map[string]any{"image": img})
}

func (h *Handler) DeleteImage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	img, err := h.DB.GetImageByID(id)
	if errors.Is(err, database.ErrNotFound) {
		writeError(w, http.StatusNotFound, "image not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to fetch image")
		return
	}

	if h.Storage.IsConfigured() {
		if err := h.Storage.DeleteObject(r.Context(), img.Key); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "failed to delete object from R2: "+err.Error())
			return
		}
	}

	if err := h.DB.DeleteImage(id); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete image record")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type batchIDsRequest struct {
	IDs     []string `json:"ids"`
	AlbumID string   `json:"album_id,omitempty"`
}

func (h *Handler) BatchDeleteImages(w http.ResponseWriter, r *http.Request) {
	var req batchIDsRequest
	if err := decodeJSON(r, &req); err != nil || len(req.IDs) == 0 {
		writeError(w, http.StatusBadRequest, "ids array is required")
		return
	}

	imgs, err := h.DB.GetImagesByIDs(req.IDs)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to query images")
		return
	}
	if len(imgs) == 0 {
		writeJSON(w, http.StatusOK, map[string]int{"deleted": 0})
		return
	}

	keys := make([]string, 0, len(imgs))
	foundIDs := make([]string, 0, len(imgs))
	for _, img := range imgs {
		keys = append(keys, img.Key)
		foundIDs = append(foundIDs, img.ID)
	}

	if h.Storage.IsConfigured() {
		if err := h.Storage.DeleteObjects(r.Context(), keys); err != nil {
			writeError(w, http.StatusUnprocessableEntity, "failed to delete objects from R2: "+err.Error())
			return
		}
	}

	if err := h.DB.DeleteImages(foundIDs); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete image records")
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"deleted": len(foundIDs)})
}

func (h *Handler) BatchMoveImages(w http.ResponseWriter, r *http.Request) {
	var req batchIDsRequest
	if err := decodeJSON(r, &req); err != nil || len(req.IDs) == 0 {
		writeError(w, http.StatusBadRequest, "ids array is required")
		return
	}
	if err := h.DB.BatchUpdateAlbum(req.IDs, req.AlbumID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to move images")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ServeImageRaw streams the image directly from Cloudflare R2 with caching and SVG XSS protection.
func (h *Handler) ServeImageRaw(w http.ResponseWriter, r *http.Request) {
	h.serveImageObject(w, r, false)
}

// DownloadImage forces browser download with Content-Disposition attachment header.
func (h *Handler) DownloadImage(w http.ResponseWriter, r *http.Request) {
	h.serveImageObject(w, r, true)
}

func (h *Handler) serveImageObject(w http.ResponseWriter, r *http.Request, asAttachment bool) {
	id := chi.URLParam(r, "id")
	img, err := h.DB.GetImageByID(id)
	if errors.Is(err, database.ErrNotFound) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, "failed to fetch image", http.StatusInternalServerError)
		return
	}

	obj, err := h.Storage.GetObject(r.Context(), img.Key)
	if err != nil {
		if errors.Is(err, storage.ErrNotConfigured) {
			http.Error(w, "storage not configured", http.StatusServiceUnavailable)
			return
		}
		http.Error(w, "failed to retrieve object from R2", http.StatusBadGateway)
		return
	}
	defer obj.Body.Close()

	ct := img.MimeType
	if ct == "" {
		ct = obj.ContentType
	}
	w.Header().Set("Content-Type", ct)
	if obj.ContentLength > 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(obj.ContentLength, 10))
	}
	if obj.ETag != "" {
		w.Header().Set("ETag", obj.ETag)
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")

	// Isolate active web formats when served via same-origin proxy so uploaded HTML/SVG
	// can never execute scripts in the R2Drop admin origin (direct R2 CDN links remain untouched).
	baseCT := strings.ToLower(ct)
	if idx := strings.Index(baseCT, ";"); idx != -1 {
		baseCT = strings.TrimSpace(baseCT[:idx])
	}
	switch baseCT {
	case "image/svg+xml":
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
	case "text/html", "application/xhtml+xml", "application/xml", "text/xml", "application/javascript", "text/javascript":
		w.Header().Set("Content-Security-Policy", "sandbox")
	}

	if asAttachment {
		safeASCII := strings.Map(func(r rune) rune {
			if r >= 32 && r <= 126 && r != '"' && r != '\\' {
				return r
			}
			return '_'
		}, img.Filename)
		if safeASCII == "" {
			safeASCII = img.ID + "." + img.Extension
		}
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"; filename*=UTF-8''%s`,
			safeASCII, url.PathEscape(img.Filename)))
	} else {
		w.Header().Set("Content-Disposition", "inline")
	}

	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, obj.Body)
}

func (h *Handler) Stats(w http.ResponseWriter, r *http.Request) {
	stats, err := h.DB.GetStats()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to compute statistics")
		return
	}
	stats.R2Configured = h.Storage.IsConfigured()
	writeJSON(w, http.StatusOK, stats)
}

func parseTags(raw string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return []string{}
	}
	if strings.HasPrefix(raw, "[") {
		var parsed []string
		if err := json.Unmarshal([]byte(raw), &parsed); err == nil {
			return cleanTagList(parsed)
		}
	}
	return cleanTagList(strings.Split(raw, ","))
}

func cleanTagList(in []string) []string {
	out := make([]string, 0, len(in))
	seen := make(map[string]bool)
	for _, t := range in {
		t = strings.TrimSpace(t)
		if t != "" && !seen[strings.ToLower(t)] {
			seen[strings.ToLower(t)] = true
			out = append(out, t)
		}
	}
	return out
}
