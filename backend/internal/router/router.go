package router

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
	"github.com/kaibush/r2drop/internal/config"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/handler"
	"github.com/kaibush/r2drop/internal/middleware"
	"github.com/kaibush/r2drop/internal/ratelimit"
)

func New(cfg *config.Config, db *database.DB, h *handler.Handler, apiLimiter *ratelimit.SlidingWindow) http.Handler {
	r := chi.NewRouter()

	r.Use(chimw.RequestID)
	r.Use(chimw.Recoverer)
	r.Use(chimw.Logger)
	r.Use(middleware.SecurityHeaders)
	if len(cfg.CORSOrigins) > 0 {
		r.Use(middleware.CORS(cfg.CORSOrigins))
	}

	// Short public image proxy URL: /i/{id}
	r.Get("/i/{id}", h.ServeImageRaw)

	r.Route("/api/v1", func(api chi.Router) {
		api.Get("/health", h.Health)

		// Public auth status & login/setup endpoints (login & setup enforce strict dedicated rate limiters)
		api.Get("/auth/status", h.AuthStatus)
		api.Post("/auth/setup", h.Setup)
		api.Post("/auth/login", h.Login)
		api.Post("/auth/logout", h.Logout)

		// Public image delivery & attachment download
		api.Get("/images/{id}/raw", h.ServeImageRaw)
		api.Get("/images/{id}/download", h.DownloadImage)

		// Authenticated admin / API-token routes
		api.Group(func(priv chi.Router) {
			priv.Use(middleware.RateLimitMiddleware(apiLimiter, cfg.TrustProxy))
			priv.Use(middleware.Authenticate(db, cfg.SecretKey))

			priv.Get("/auth/me", h.Me)
			priv.Put("/auth/password", h.ChangePassword)
			priv.Put("/auth/profile", h.UpdateProfile)

			priv.Get("/stats", h.Stats)

			priv.Get("/images", h.ListImages)
			priv.Post("/images", h.UploadImages)
			priv.Get("/images/{id}", h.GetImage)
			priv.Patch("/images/{id}", h.UpdateImage)
			priv.Delete("/images/{id}", h.DeleteImage)
			priv.Post("/images/batch/delete", h.BatchDeleteImages)
			priv.Post("/images/batch/move", h.BatchMoveImages)

			priv.Get("/albums", h.ListAlbums)
			priv.Post("/albums", h.CreateAlbum)
			priv.Patch("/albums/{id}", h.UpdateAlbum)
			priv.Delete("/albums/{id}", h.DeleteAlbum)

			priv.Get("/settings", h.GetSettings)
			priv.Put("/settings", h.UpdateSettings)
			priv.Post("/settings/r2/test", h.TestR2Connection)

			priv.Get("/tokens", h.ListAPITokens)
			priv.Post("/tokens", h.CreateAPIToken)
			priv.Delete("/tokens/{id}", h.DeleteAPIToken)
		})
	})

	// Serve compiled SPA frontend if static directory exists
	if info, err := os.Stat(cfg.StaticDir); err == nil && info.IsDir() {
		r.NotFound(spaHandler(cfg))
	} else {
		r.Get("/", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"service":"r2drop","status":"running","api":"/api/v1/health"}`))
		})
	}

	return r
}

func spaHandler(cfg *config.Config) http.HandlerFunc {
	absRoot, _ := filepath.Abs(cfg.StaticDir)
	fileServer := http.FileServer(http.Dir(absRoot))

	return func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}

		cleaned := path.Clean("/" + r.URL.Path)
		candidate := filepath.Join(absRoot, filepath.FromSlash(cleaned))

		// Prevent directory traversal outside staticDir
		if !strings.HasPrefix(candidate, absRoot) {
			http.NotFound(w, r)
			return
		}

		if info, err := os.Stat(candidate); err == nil && !info.IsDir() && cleaned != "/index.html" {
			if strings.HasPrefix(cleaned, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache")
			}
			fileServer.ServeHTTP(w, r)
			return
		}

		indexPath := filepath.Join(absRoot, "index.html")
		rawHTML, err := os.ReadFile(indexPath)
		if err != nil {
			http.NotFound(w, r)
			return
		}

		htmlStr := string(rawHTML)
		if base := handler.ResolveBasePath(r, cfg); base != "" {
			inject := `<script>window.__R2DROP_BASE__="` + base + `";</script>`
			htmlStr = strings.Replace(htmlStr, "</head>", inject+"</head>", 1)
		}

		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		w.Header().Set("X-Served-At", time.Now().UTC().Format(time.RFC3339))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(htmlStr))
	}
}
