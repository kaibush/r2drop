package config

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Config holds runtime configuration loaded from environment variables.
type Config struct {
	Host           string
	Port           int
	BasePath       string
	DataDir        string
	StaticDir      string
	SecretKey      []byte
	TrustProxy     bool
	CookieSecure   bool
	SessionTTL     time.Duration
	MaxUploadBytes int64
	CORSOrigins    []string

	// Rate limiting configuration for auth endpoints
	LoginWindowLimit    int
	LoginWindowDuration time.Duration
	LoginMaxFailures    int
	LoginLockoutPeriod  time.Duration

	// Optional R2 seed settings from environment variables
	EnvR2AccountID       string
	EnvR2AccessKeyID     string
	EnvR2SecretAccessKey string
	EnvR2Bucket          string
	EnvR2PublicURL       string
	EnvR2Endpoint        string
	EnvR2PathTemplate    string

	// Optional headless admin initialization (only used if DB has no users)
	EnvAdminUser string
	EnvAdminPass string
}

// Load builds Config from environment variables and ensures data directory & secret key exist.
func Load() (*Config, error) {
	dataDir := getEnv("R2DROP_DATA_DIR", "./data")
	if err := os.MkdirAll(dataDir, 0o750); err != nil {
		return nil, err
	}

	secretKey, err := resolveSecretKey(dataDir)
	if err != nil {
		return nil, err
	}

	maxUploadMB := getEnvInt("R2DROP_MAX_UPLOAD_MB", 25)
	if maxUploadMB <= 0 {
		maxUploadMB = 25
	}

	sessionHours := getEnvInt("R2DROP_SESSION_HOURS", 168) // 7 days default
	if sessionHours <= 0 {
		sessionHours = 168
	}

	var corsOrigins []string
	if raw := strings.TrimSpace(os.Getenv("R2DROP_CORS_ORIGINS")); raw != "" {
		for _, part := range strings.Split(raw, ",") {
			if p := strings.TrimSpace(part); p != "" {
				corsOrigins = append(corsOrigins, p)
			}
		}
	}

	return &Config{
		Host:                 getEnv("R2DROP_HOST", "0.0.0.0"),
		Port:                 getEnvInt("R2DROP_PORT", 8080),
		BasePath:             NormalizeBasePath(getEnv("R2DROP_BASE_PATH", "")),
		DataDir:              dataDir,
		StaticDir:            getEnv("R2DROP_STATIC_DIR", "./web"),
		SecretKey:            secretKey,
		TrustProxy:           getEnvBool("R2DROP_TRUST_PROXY", false),
		CookieSecure:         getEnvBool("R2DROP_COOKIE_SECURE", false),
		SessionTTL:           time.Duration(sessionHours) * time.Hour,
		MaxUploadBytes:       int64(maxUploadMB) * 1024 * 1024,
		CORSOrigins:          corsOrigins,
		LoginWindowLimit:     getEnvInt("R2DROP_LOGIN_RATE_LIMIT", 10),
		LoginWindowDuration:  time.Duration(getEnvInt("R2DROP_LOGIN_RATE_WINDOW_SEC", 60)) * time.Second,
		LoginMaxFailures:     getEnvInt("R2DROP_LOGIN_MAX_FAILURES", 5),
		LoginLockoutPeriod:   time.Duration(getEnvInt("R2DROP_LOGIN_LOCKOUT_SEC", 900)) * time.Second,
		EnvR2AccountID:       strings.TrimSpace(os.Getenv("R2_ACCOUNT_ID")),
		EnvR2AccessKeyID:     strings.TrimSpace(os.Getenv("R2_ACCESS_KEY_ID")),
		EnvR2SecretAccessKey: strings.TrimSpace(os.Getenv("R2_SECRET_ACCESS_KEY")),
		EnvR2Bucket:          strings.TrimSpace(os.Getenv("R2_BUCKET")),
		EnvR2PublicURL:       strings.TrimRight(strings.TrimSpace(os.Getenv("R2_PUBLIC_URL")), "/"),
		EnvR2Endpoint:        strings.TrimRight(strings.TrimSpace(os.Getenv("R2_ENDPOINT")), "/"),
		EnvR2PathTemplate:    strings.TrimSpace(os.Getenv("R2_PATH_TEMPLATE")),
		EnvAdminUser:         strings.TrimSpace(os.Getenv("R2DROP_ADMIN_USER")),
		EnvAdminPass:         os.Getenv("R2DROP_ADMIN_PASS"),
	}, nil
}

func resolveSecretKey(dataDir string) ([]byte, error) {
	if envKey := strings.TrimSpace(os.Getenv("R2DROP_SECRET_KEY")); envKey != "" {
		if decoded, err := hex.DecodeString(envKey); err == nil && len(decoded) >= 32 {
			return decoded[:32], nil
		}
		key := make([]byte, 32)
		copy(key, []byte(envKey))
		return key, nil
	}

	secretFile := filepath.Join(dataDir, ".secret")
	if b, err := os.ReadFile(secretFile); err == nil {
		if decoded, err := hex.DecodeString(strings.TrimSpace(string(b))); err == nil && len(decoded) == 32 {
			return decoded, nil
		}
	}

	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return nil, err
	}
	if err := os.WriteFile(secretFile, []byte(hex.EncodeToString(raw)), 0o600); err != nil {
		return nil, err
	}
	return raw, nil
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	if v := strings.TrimSpace(strings.ToLower(os.Getenv(key))); v != "" {
		switch v {
		case "1", "true", "yes", "on":
			return true
		case "0", "false", "no", "off":
			return false
		}
	}
	return fallback
}

// NormalizeBasePath returns "" for root or "/prefix" without trailing slash.
func NormalizeBasePath(raw string) string {
	p := strings.TrimSpace(raw)
	if p == "" || p == "/" {
		return ""
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	p = strings.TrimRight(p, "/")
	if strings.Contains(p, "..") {
		return ""
	}
	return p
}
