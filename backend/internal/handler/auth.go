package handler

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kaibush/r2drop/internal/crypto"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/middleware"
	"github.com/kaibush/r2drop/internal/model"
)

var usernameRe = regexp.MustCompile(`^[a-zA-Z0-9._-]{3,32}$`)

type setupRequest struct {
	Username    string            `json:"username"`
	DisplayName string            `json:"display_name"`
	Password    string            `json:"password"`
	SiteTitle   string            `json:"site_title"`
	R2          *model.R2Settings `json:"r2,omitempty"`
}

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

type updateProfileRequest struct {
	DisplayName string `json:"display_name"`
}

func (h *Handler) AuthStatus(w http.ResponseWriter, r *http.Request) {
	count, err := h.DB.CountUsers()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to check initialization status")
		return
	}

	settings, _ := h.LoadAppSettings(false)
	user := middleware.TryResolveUser(r, h.DB, h.Cfg.SecretKey)

	resp := map[string]any{
		"initialized":         count > 0,
		"authenticated":       user != nil,
		"r2_configured":       h.Storage.IsConfigured(),
		"site_title":          settings.SiteTitle,
		"max_upload_mb":       settings.MaxUploadMB,
		"default_copy_format": settings.DefaultCopyFmt,
		"version":             AppVersion,
	}
	if user != nil {
		resp["user"] = user
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) Setup(w http.ResponseWriter, r *http.Request) {
	ip := middleware.ClientIP(r, h.Cfg.TrustProxy)
	dec := h.SetupGuard.Allow(ip)
	w.Header().Set("X-RateLimit-Limit", strconv.Itoa(dec.Limit))
	w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(dec.Remaining))
	w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(dec.ResetAt.Unix(), 10))
	if !dec.Allowed {
		w.Header().Set("Retry-After", strconv.Itoa(dec.RetryAfterSeconds))
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error":               "too many setup attempts, please retry later",
			"retry_after_seconds": dec.RetryAfterSeconds,
		})
		return
	}

	var req setupRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	req.Username = strings.TrimSpace(req.Username)
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	if !usernameRe.MatchString(req.Username) {
		writeError(w, http.StatusBadRequest, "username must be 3-32 characters (letters, numbers, ., _, -)")
		return
	}
	if len(req.Password) < 8 || len(req.Password) > 128 {
		writeError(w, http.StatusBadRequest, "password must be between 8 and 128 characters")
		return
	}
	if req.DisplayName == "" {
		req.DisplayName = req.Username
	}

	hash, err := crypto.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}

	now := time.Now().UTC()
	admin := &model.User{
		ID:           uuid.NewString(),
		Username:     req.Username,
		DisplayName:  req.DisplayName,
		PasswordHash: hash,
		Role:         "admin",
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	if err := h.DB.CreateInitialAdmin(admin); err != nil {
		if errors.Is(err, database.ErrAlreadyInitialized) {
			writeError(w, http.StatusConflict, "administrator account has already been initialized")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to initialize administrator")
		return
	}

	if strings.TrimSpace(req.SiteTitle) != "" {
		_ = h.DB.SetSettings(map[string]string{"site_title": strings.TrimSpace(req.SiteTitle)})
	}

	if req.R2 != nil && (req.R2.AccountID != "" || req.R2.Endpoint != "" || req.R2.Bucket != "") {
		_ = h.SaveR2Settings(*req.R2)
	}

	if err := h.issueSessionCookie(w, r, admin); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create session")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"user":          admin,
		"r2_configured": h.Storage.IsConfigured(),
	})
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	count, err := h.DB.CountUsers()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to verify initialization state")
		return
	}
	if count == 0 {
		writeError(w, http.StatusPreconditionRequired, "system not initialized; please complete initial setup first")
		return
	}

	var req loginRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	req.Username = strings.TrimSpace(req.Username)

	ip := middleware.ClientIP(r, h.Cfg.TrustProxy)
	decision := h.LoginGuard.Check(ip, strings.ToLower(req.Username))
	w.Header().Set("X-RateLimit-Limit", strconv.Itoa(decision.Limit))
	w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(decision.Remaining))
	w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(decision.ResetAt.Unix(), 10))
	if !decision.Allowed {
		w.Header().Set("Retry-After", strconv.Itoa(decision.RetryAfterSeconds))
		msg := "too many login attempts, please wait before trying again"
		if decision.LockedOut {
			msg = "account temporarily locked due to repeated failed login attempts"
		}
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error":               msg,
			"locked_out":          decision.LockedOut,
			"retry_after_seconds": decision.RetryAfterSeconds,
		})
		return
	}

	if req.Username == "" || req.Password == "" {
		writeError(w, http.StatusBadRequest, "username and password are required")
		return
	}

	user, err := h.DB.GetUserByUsername(req.Username)
	valid := err == nil && crypto.VerifyPassword(req.Password, user.PasswordHash)
	if !valid {
		remaining, retryAfter := h.LoginGuard.RecordFailure(ip, strings.ToLower(req.Username))
		if retryAfter > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
			writeJSON(w, http.StatusTooManyRequests, map[string]any{
				"error":               "too many failed login attempts, temporarily locked",
				"locked_out":          true,
				"remaining_attempts":  0,
				"retry_after_seconds": retryAfter,
			})
			return
		}
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"error":              "invalid username or password",
			"remaining_attempts": remaining,
		})
		return
	}

	h.LoginGuard.RecordSuccess(ip, strings.ToLower(req.Username))
	if err := h.issueSessionCookie(w, r, user); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create session")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"user":          user,
		"r2_configured": h.Storage.IsConfigured(),
	})
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	cookiePath := h.basePath(r)
	if cookiePath == "" {
		cookiePath = "/"
	}
	http.SetCookie(w, &http.Cookie{
		Name:     middleware.SessionCookieName,
		Value:    "",
		Path:     cookiePath,
		HttpOnly: true,
		Secure:   h.Cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	user := middleware.UserFromContext(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (h *Handler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	user := middleware.UserFromContext(r.Context())
	var req changePasswordRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if !crypto.VerifyPassword(req.CurrentPassword, user.PasswordHash) {
		writeError(w, http.StatusUnauthorized, "current password is incorrect")
		return
	}
	if len(req.NewPassword) < 8 || len(req.NewPassword) > 128 {
		writeError(w, http.StatusBadRequest, "new password must be between 8 and 128 characters")
		return
	}

	newHash, err := crypto.HashPassword(req.NewPassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}
	if err := h.DB.UpdateUserPassword(user.ID, newHash); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update password")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	user := middleware.UserFromContext(r.Context())
	var req updateProfileRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	name := strings.TrimSpace(req.DisplayName)
	if name == "" || len(name) > 64 {
		writeError(w, http.StatusBadRequest, "display name must be 1-64 characters")
		return
	}
	if err := h.DB.UpdateUserProfile(user.ID, name); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update profile")
		return
	}
	user.DisplayName = name
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (h *Handler) issueSessionCookie(w http.ResponseWriter, r *http.Request, u *model.User) error {
	token, err := crypto.SignSession(h.Cfg.SecretKey, u.ID, u.Username, u.Role, h.Cfg.SessionTTL)
	if err != nil {
		return err
	}
	cookiePath := h.basePath(r)
	if cookiePath == "" {
		cookiePath = "/"
	}
	http.SetCookie(w, &http.Cookie{
		Name:     middleware.SessionCookieName,
		Value:    token,
		Path:     cookiePath,
		HttpOnly: true,
		Secure:   h.Cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(h.Cfg.SessionTTL.Seconds()),
	})
	return nil
}
