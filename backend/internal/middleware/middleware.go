package middleware

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/kaibush/r2drop/internal/crypto"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/model"
	"github.com/kaibush/r2drop/internal/ratelimit"
)

const SessionCookieName = "r2drop_session"

type contextKey string

const userContextKey contextKey = "auth_user"

func UserFromContext(ctx context.Context) *model.User {
	u, _ := ctx.Value(userContextKey).(*model.User)
	return u
}

// ClientIP extracts the real client IP safely, honoring proxy headers only when trustProxy is enabled.
func ClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if cfIP := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cfIP != "" {
			return cfIP
		}
		if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
			if idx := strings.Index(xff, ","); idx != -1 {
				return strings.TrimSpace(xff[:idx])
			}
			return xff
		}
		if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
			return xri
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

// SecurityHeaders adds sensible baseline security headers to all HTTP responses.
func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

// CORS adds CORS headers when R2DROP_CORS_ORIGINS is explicitly configured (e.g. separate frontend host).
func CORS(allowedOrigins []string) func(http.Handler) http.Handler {
	allowSet := make(map[string]bool, len(allowedOrigins))
	allowAll := false
	for _, o := range allowedOrigins {
		if o == "*" {
			allowAll = true
		}
		allowSet[strings.TrimRight(o, "/")] = true
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := strings.TrimRight(r.Header.Get("Origin"), "/")
			if origin != "" && (allowAll || allowSet[origin]) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-API-Key")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
				w.Header().Add("Vary", "Origin")
			}
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// Authenticate resolves the current user from either the HttpOnly session cookie or an API token.
func Authenticate(db *database.DB, secret []byte) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u := resolveUser(r, db, secret)
			if u == nil {
				writeJSONError(w, http.StatusUnauthorized, "authentication required")
				return
			}
			ctx := context.WithValue(r.Context(), userContextKey, u)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// TryResolveUser attempts to resolve the authenticated user without failing the request.
func TryResolveUser(r *http.Request, db *database.DB, secret []byte) *model.User {
	return resolveUser(r, db, secret)
}

func resolveUser(r *http.Request, db *database.DB, secret []byte) *model.User {
	// 1. Check X-API-Key or Authorization: Bearer r2d_...
	apiKey := strings.TrimSpace(r.Header.Get("X-API-Key"))
	authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
	if apiKey == "" && strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
		token := strings.TrimSpace(authHeader[7:])
		if strings.HasPrefix(token, "r2d_") {
			apiKey = token
		} else if claims, err := crypto.ParseSession(secret, token); err == nil {
			if u, err := db.GetUserByID(claims.UserID); err == nil {
				return u
			}
		}
	}
	if apiKey != "" {
		hash := crypto.HashToken(apiKey)
		if u, _, err := db.LookupAPIToken(hash); err == nil {
			return u
		}
		return nil
	}

	// 2. Check HttpOnly session cookie
	if c, err := r.Cookie(SessionCookieName); err == nil && c.Value != "" {
		if claims, err := crypto.ParseSession(secret, c.Value); err == nil {
			if u, err := db.GetUserByID(claims.UserID); err == nil {
				return u
			}
		}
	}
	return nil
}

// RateLimitMiddleware wraps a general SlidingWindow limiter around HTTP routes.
func RateLimitMiddleware(sw *ratelimit.SlidingWindow, trustProxy bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ip := ClientIP(r, trustProxy)
			dec := sw.Allow(ip)
			w.Header().Set("X-RateLimit-Limit", strconv.Itoa(dec.Limit))
			w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(dec.Remaining))
			w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(dec.ResetAt.Unix(), 10))
			if !dec.Allowed {
				w.Header().Set("Retry-After", strconv.Itoa(dec.RetryAfterSeconds))
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusTooManyRequests)
				_ = json.NewEncoder(w).Encode(map[string]any{
					"error":               "too many requests, please slow down",
					"retry_after_seconds": dec.RetryAfterSeconds,
				})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func writeJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}
