package service

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"net/http"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	_ "golang.org/x/image/webp"
)

var (
	ErrUnsupportedImageType = errors.New("unsupported image format; allowed: PNG, JPEG, WebP, GIF, AVIF, SVG, ICO, BMP")
	ErrFileTooLarge         = errors.New("image file exceeds maximum allowed upload size")
	ErrEmptyFile            = errors.New("uploaded file is empty")
)

type ImageMeta struct {
	MimeType  string
	Extension string
	Width     int
	Height    int
	SHA256    string
	Size      int64
}

var allowedMimeToExt = map[string]string{
	"image/png":                "png",
	"image/jpeg":               "jpg",
	"image/webp":               "webp",
	"image/gif":                "gif",
	"image/avif":               "avif",
	"image/svg+xml":            "svg",
	"image/x-icon":             "ico",
	"image/vnd.microsoft.icon": "ico",
	"image/bmp":                "bmp",
}

var (
	svgWidthRe   = regexp.MustCompile(`(?i)\bwidth\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)`)
	svgHeightRe  = regexp.MustCompile(`(?i)\bheight\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)`)
	svgViewBoxRe = regexp.MustCompile(`(?i)\bviewBox\s*=\s*["']\s*[0-9.\-]+\s+[0-9.\-]+\s+([0-9.]+)\s+([0-9.]+)`)
	unsafeNameRe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)
)

// InspectImage validates an uploaded image buffer by magic bytes, extracts dimensions, and computes SHA-256.
func InspectImage(data []byte, originalName string, maxBytes int64) (*ImageMeta, error) {
	if len(data) == 0 {
		return nil, ErrEmptyFile
	}
	if maxBytes > 0 && int64(len(data)) > maxBytes {
		return nil, ErrFileTooLarge
	}

	mimeType := detectMimeType(data, originalName)
	ext, ok := allowedMimeToExt[mimeType]
	if !ok {
		return nil, fmt.Errorf("%w (detected: %s)", ErrUnsupportedImageType, mimeType)
	}

	width, height := decodeDimensions(data, mimeType)
	sum := sha256.Sum256(data)

	return &ImageMeta{
		MimeType:  mimeType,
		Extension: ext,
		Width:     width,
		Height:    height,
		SHA256:    hex.EncodeToString(sum[:]),
		Size:      int64(len(data)),
	}, nil
}

func detectMimeType(data []byte, originalName string) string {
	sniffLen := len(data)
	if sniffLen > 512 {
		sniffLen = 512
	}
	head := data[:sniffLen]

	// AVIF ISOBMFF ftyp check ("ftypavif" or "ftypavis")
	if len(data) >= 12 && string(data[4:8]) == "ftyp" {
		brand := string(data[8:12])
		if brand == "avif" || brand == "avis" || brand == "mif1" {
			if bytes.Contains(head, []byte("avif")) || bytes.Contains(head, []byte("avis")) {
				return "image/avif"
			}
		}
	}

	detected := http.DetectContentType(head)
	if idx := strings.Index(detected, ";"); idx != -1 {
		detected = strings.TrimSpace(detected[:idx])
	}

	// Detect SVG reliably from XML/text payload
	if detected == "text/xml" || detected == "text/plain" || detected == "application/xml" || detected == "text/html" {
		trimmed := strings.TrimSpace(string(head))
		lower := strings.ToLower(trimmed)
		if strings.Contains(lower, "<svg") && (strings.HasSuffix(strings.ToLower(originalName), ".svg") || strings.HasPrefix(lower, "<svg") || strings.HasPrefix(lower, "<?xml")) {
			return "image/svg+xml"
		}
	}

	return detected
}

func decodeDimensions(data []byte, mimeType string) (int, int) {
	if mimeType == "image/svg+xml" {
		return parseSVGDimensions(data)
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err == nil {
		return cfg.Width, cfg.Height
	}
	return 0, 0
}

func parseSVGDimensions(data []byte) (int, int) {
	sample := data
	if len(sample) > 4096 {
		sample = sample[:4096]
	}
	text := string(sample)
	wMatch := svgWidthRe.FindStringSubmatch(text)
	hMatch := svgHeightRe.FindStringSubmatch(text)
	if len(wMatch) == 2 && len(hMatch) == 2 {
		w, _ := strconv.ParseFloat(wMatch[1], 64)
		h, _ := strconv.ParseFloat(hMatch[1], 64)
		if w > 0 && h > 0 {
			return int(w), int(h)
		}
	}
	if vb := svgViewBoxRe.FindStringSubmatch(text); len(vb) == 3 {
		w, _ := strconv.ParseFloat(vb[1], 64)
		h, _ := strconv.ParseFloat(vb[2], 64)
		if w > 0 && h > 0 {
			return int(w), int(h)
		}
	}
	return 0, 0
}

// BuildObjectKey expands the user-configured path template into a clean R2 object key.
// Supported placeholders: {yyyy}, {mm}, {dd}, {uuid}, {shortid}, {filename}, {ext}, {timestamp}
func BuildObjectKey(template, originalName, ext string) string {
	tpl := strings.TrimSpace(template)
	if tpl == "" {
		tpl = "{yyyy}/{mm}/{shortid}-{filename}.{ext}"
	}

	now := time.Now().UTC()
	id := uuid.NewString()
	shortID := strings.ReplaceAll(id, "-", "")[:10]

	base := strings.TrimSuffix(filepath.Base(originalName), filepath.Ext(originalName))
	base = sanitizeFilenameStem(base)
	if base == "" {
		base = "image"
	}
	if len(base) > 48 {
		base = base[:48]
	}

	replacer := strings.NewReplacer(
		"{yyyy}", now.Format("2006"),
		"{mm}", now.Format("01"),
		"{dd}", now.Format("02"),
		"{uuid}", id,
		"{shortid}", shortID,
		"{filename}", base,
		"{ext}", ext,
		"{timestamp}", strconv.FormatInt(now.Unix(), 10),
	)

	key := replacer.Replace(tpl)
	key = strings.TrimLeft(key, "/")
	key = strings.ReplaceAll(key, "..", "")
	for strings.Contains(key, "//") {
		key = strings.ReplaceAll(key, "//", "/")
	}
	if !strings.HasSuffix(strings.ToLower(key), "."+ext) {
		key = key + "." + ext
	}
	return key
}

func sanitizeFilenameStem(s string) string {
	s = strings.TrimSpace(s)
	s = strings.ReplaceAll(s, " ", "-")
	s = unsafeNameRe.ReplaceAllString(s, "")
	s = strings.Trim(s, ".-_")
	return strings.ToLower(s)
}

// CleanDisplayName returns a tidy filename suitable for gallery display & downloads.
func CleanDisplayName(originalName, ext string) string {
	base := strings.TrimSpace(filepath.Base(originalName))
	if base == "" || base == "." || base == "/" {
		return fmt.Sprintf("paste-%s.%s", time.Now().Format("20060102-150405"), ext)
	}
	if filepath.Ext(base) == "" {
		return base + "." + ext
	}
	return base
}
