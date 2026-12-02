package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/google/uuid"
	"github.com/kaibush/r2drop/internal/config"
	"github.com/kaibush/r2drop/internal/crypto"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/handler"
	"github.com/kaibush/r2drop/internal/model"
	"github.com/kaibush/r2drop/internal/ratelimit"
	"github.com/kaibush/r2drop/internal/router"
	"github.com/kaibush/r2drop/internal/storage"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("failed to load configuration: %v", err)
	}

	db, err := database.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("failed to initialize database: %v", err)
	}
	defer func() { _ = db.Close() }()

	store := storage.NewManager()
	loginGuard := ratelimit.NewLoginGuard(
		cfg.LoginWindowLimit,
		cfg.LoginWindowDuration,
		cfg.LoginMaxFailures,
		cfg.LoginLockoutPeriod,
	)
	defer loginGuard.Close()

	setupGuard := ratelimit.NewSlidingWindow(10, 5*time.Minute)
	defer setupGuard.Close()

	apiLimiter := ratelimit.NewSlidingWindow(240, time.Minute)
	defer apiLimiter.Close()

	h := handler.New(cfg, db, store, loginGuard, setupGuard)

	// Hydrate persisted R2 settings or optional environment seed
	bootstrapSettings(cfg, db, h, store)
	bootstrapOptionalAdmin(cfg, db)

	srv := &http.Server{
		Addr:              fmt.Sprintf("%s:%d", cfg.Host, cfg.Port),
		Handler:           router.New(cfg, db, h, apiLimiter),
		ReadHeaderTimeout: 15 * time.Second,
		ReadTimeout:       5 * time.Minute,
		WriteTimeout:      5 * time.Minute,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("R2Drop v%s listening on http://%s (data: %s, r2_configured: %v)",
			handler.AppVersion, srv.Addr, cfg.DataDir, store.IsConfigured())
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server failed: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("shutting down gracefully...")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("graceful shutdown error: %v", err)
	}
}

func bootstrapSettings(cfg *config.Config, db *database.DB, h *handler.Handler, store *storage.Manager) {
	settings, err := h.LoadAppSettings(true)
	if err != nil {
		log.Printf("warning: failed to load saved settings: %v", err)
		return
	}

	if settings.R2.Configured {
		if err := store.Configure(settings.R2); err != nil {
			log.Printf("warning: failed to configure R2 from database: %v", err)
		}
		return
	}

	// If DB has no R2 config yet, seed from environment variables if supplied
	if (cfg.EnvR2AccountID != "" || cfg.EnvR2Endpoint != "") && cfg.EnvR2AccessKeyID != "" && cfg.EnvR2SecretAccessKey != "" && cfg.EnvR2Bucket != "" {
		seed := model.R2Settings{
			AccountID:       cfg.EnvR2AccountID,
			AccessKeyID:     cfg.EnvR2AccessKeyID,
			SecretAccessKey: cfg.EnvR2SecretAccessKey,
			Bucket:          cfg.EnvR2Bucket,
			PublicURL:       cfg.EnvR2PublicURL,
			Endpoint:        cfg.EnvR2Endpoint,
			PathTemplate:    cfg.EnvR2PathTemplate,
		}
		if err := h.SaveR2Settings(seed); err != nil {
			log.Printf("warning: failed to seed R2 config from env: %v", err)
		} else {
			log.Printf("seeded Cloudflare R2 configuration from environment variables (bucket: %s)", seed.Bucket)
		}
	}
}

func bootstrapOptionalAdmin(cfg *config.Config, db *database.DB) {
	if cfg.EnvAdminUser == "" || len(cfg.EnvAdminPass) < 8 {
		return
	}
	count, err := db.CountUsers()
	if err != nil || count > 0 {
		return
	}
	hash, err := crypto.HashPassword(cfg.EnvAdminPass)
	if err != nil {
		log.Printf("warning: failed to hash env admin password: %v", err)
		return
	}
	now := time.Now().UTC()
	err = db.CreateInitialAdmin(&model.User{
		ID:           uuid.NewString(),
		Username:     cfg.EnvAdminUser,
		DisplayName:  cfg.EnvAdminUser,
		PasswordHash: hash,
		Role:         "admin",
		CreatedAt:    now,
		UpdatedAt:    now,
	})
	if err == nil {
		log.Printf("initialized administrator %q from environment variables", cfg.EnvAdminUser)
	}
}
