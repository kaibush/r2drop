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
	"mime"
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
	ErrUnsupportedImageType = errors.New("unsupported file type")
	ErrFileTooLarge         = errors.New("file exceeds maximum allowed upload size")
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

var imageMimeToExt = map[string]string{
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

var extToMime = map[string]string{
	// Images
	"png":  "image/png",
	"jpg":  "image/jpeg",
	"jpeg": "image/jpeg",
	"webp": "image/webp",
	"gif":  "image/gif",
	"avif": "image/avif",
	"svg":  "image/svg+xml",
	"ico":  "image/x-icon",
	"bmp":  "image/bmp",
	// Web & Code & Text
	"html": "text/html; charset=utf-8",
	"htm":  "text/html; charset=utf-8",
	"css":  "text/css; charset=utf-8",
	"js":   "application/javascript; charset=utf-8",
	"mjs":  "application/javascript; charset=utf-8",
	"cjs":  "application/javascript; charset=utf-8",
	"ts":   "text/plain; charset=utf-8",
	"tsx":  "text/plain; charset=utf-8",
	"jsx":  "text/plain; charset=utf-8",
	"json": "application/json; charset=utf-8",
	"md":   "text/markdown; charset=utf-8",
	"txt":  "text/plain; charset=utf-8",
	"log":  "text/plain; charset=utf-8",
	"xml":  "application/xml; charset=utf-8",
	"yaml": "text/yaml; charset=utf-8",
	"yml":  "text/yaml; charset=utf-8",
	"toml": "text/plain; charset=utf-8",
	"ini":  "text/plain; charset=utf-8",
	"csv":  "text/csv; charset=utf-8",
	"sql":  "text/plain; charset=utf-8",
	"sh":   "text/plain; charset=utf-8",
	"py":   "text/plain; charset=utf-8",
	"go":   "text/plain; charset=utf-8",
	"rs":   "text/plain; charset=utf-8",
	"java": "text/plain; charset=utf-8",
	"c":    "text/plain; charset=utf-8",
	"cpp":  "text/plain; charset=utf-8",
	"h":    "text/plain; charset=utf-8",
	// Video
	"mp4":  "video/mp4",
	"webm": "video/webm",
	"mov":  "video/quicktime",
	"mkv":  "video/x-matroska",
	"m4v":  "video/x-m4v",
	// Audio
	"mp3":  "audio/mpeg",
	"wav":  "audio/wav",
	"ogg":  "audio/ogg",
	"flac": "audio/flac",
	"m4a":  "audio/mp4",
	"aac":  "audio/aac",
	// Documents
	"pdf":  "application/pdf",
	"doc":  "application/msword",
	"docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"xls":  "application/vnd.ms-excel",
	"xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"ppt":  "application/vnd.ms-powerpoint",
	"pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	"epub": "application/epub+zip",
	// Archives & Fonts
	"zip":   "application/zip",
	"tar":   "application/x-tar",
	"gz":    "application/gzip",
	"tgz":   "application/gzip",
	"7z":    "application/x-7z-compressed",
	"rar":   "application/vnd.rar",
	"bz2":   "application/x-bzip2",
	"xz":    "application/x-xz",
	"woff":  "font/woff",
	"woff2": "font/woff2",
	"ttf":   "font/ttf",
	"otf":   "font/otf",
}

var (
	svgWidthRe   = regexp.MustCompile(`(?i)\bwidth\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)`)
	svgHeightRe  = regexp.MustCompile(`(?i)\bheight\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)`)
	svgViewBoxRe = regexp.MustCompile(`(?i)\bviewBox\s*=\s*["']\s*[0-9.\-]+\s+[0-9.\-]+\s+([0-9.]+)\s+([0-9.]+)`)
	unsafeNameRe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)
	safeExtRe    = regexp.MustCompile(`^[a-z0-9]{1,12}$`)
)

// InspectFile validates an uploaded file buffer, detects its MIME type & extension,
// extracts dimensions for image formats, and computes SHA-256.
func InspectFile(data []byte, originalName string, maxBytes int64) (*ImageMeta, error) {
	if len(data) == 0 {
		return nil, ErrEmptyFile
	}
	if maxBytes > 0 && int64(len(data)) > maxBytes {
		return nil, ErrFileTooLarge
	}

	mimeType, ext := detectFileType(data, originalName)

	width, height := 0, 0
	baseMime := stripMimeParams(mimeType)
	if _, isImg := imageMimeToExt[baseMime]; isImg {
		width, height = decodeDimensions(data, baseMime)
	}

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

// InspectImage is kept as a compatibility alias for InspectFile.
func InspectImage(data []byte, originalName string, maxBytes int64) (*ImageMeta, error) {
	return InspectFile(data, originalName, maxBytes)
}

func stripMimeParams(ct string) string {
	if idx := strings.Index(ct, ";"); idx != -1 {
		return strings.TrimSpace(strings.ToLower(ct[:idx]))
	}
	return strings.TrimSpace(strings.ToLower(ct))
}

func detectFileType(data []byte, originalName string) (mimeType, ext string) {
	sniffLen := len(data)
	if sniffLen > 512 {
		sniffLen = 512
	}
	head := data[:sniffLen]

	// Extract sanitized extension from filename if present
	rawExt := strings.ToLower(strings.TrimPrefix(filepath.Ext(originalName), "."))
	if !safeExtRe.MatchString(rawExt) {
		rawExt = ""
	}

	// 1. AVIF ISOBMFF check
	if len(data) >= 12 && string(data[4:8]) == "ftyp" {
		brand := string(data[8:12])
		if (brand == "avif" || brand == "avis" || brand == "mif1") &&
			(bytes.Contains(head, []byte("avif")) || bytes.Contains(head, []byte("avis"))) {
			return "image/avif", "avif"
		}
	}

	detectedRaw := http.DetectContentType(head)
	detectedBase := stripMimeParams(detectedRaw)

	// 2. If magic bytes unmistakably identify a raster image, trust magic bytes
	if imgExt, ok := imageMimeToExt[detectedBase]; ok {
		return detectedBase, imgExt
	}

	// 3. Detect SVG from XML/text payload
	if detectedBase == "text/xml" || detectedBase == "text/plain" || detectedBase == "application/xml" || detectedBase == "text/html" {
		trimmed := strings.TrimSpace(string(head))
		lower := strings.ToLower(trimmed)
		if strings.Contains(lower, "<svg") && (rawExt == "svg" || strings.HasPrefix(lower, "<svg") || strings.HasPrefix(lower, "<?xml")) {
			return "image/svg+xml", "svg"
		}
	}

	// 4. Honor well-known filename extensions (e.g. .html, .md, .json, .css, .js, .pdf, .mp4, .zip)
	if rawExt != "" {
		if mapped, ok := extToMime[rawExt]; ok {
			normExt := rawExt
			if normExt == "jpeg" {
				normExt = "jpg"
			}
			return mapped, normExt
		}
		if stdMime := mime.TypeByExtension("." + rawExt); stdMime != "" {
			return stdMime, rawExt
		}
		if detectedRaw != "" {
			return detectedRaw, rawExt
		}
		return "application/octet-stream", rawExt
	}

	// 5. No filename extension: infer extension from detected MIME
	switch detectedBase {
	case "text/html":
		return "text/html; charset=utf-8", "html"
	case "application/pdf":
		return "application/pdf", "pdf"
	case "application/zip":
		return "application/zip", "zip"
	case "application/x-gzip":
		return "application/gzip", "gz"
	case "video/mp4":
		return "video/mp4", "mp4"
	case "video/webm":
		return "video/webm", "webm"
	case "audio/mpeg":
		return "audio/mpeg", "mp3"
	case "text/plain":
		return "text/plain; charset=utf-8", "txt"
	}

	if detectedRaw == "" {
		detectedRaw = "application/octet-stream"
	}
	return detectedRaw, "bin"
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
		base = "file"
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
	if ext != "" && !strings.HasSuffix(strings.ToLower(key), "."+ext) {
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
		return fmt.Sprintf("upload-%s.%s", time.Now().Format("20060102-150405"), ext)
	}
	if filepath.Ext(base) == "" && ext != "" {
		return base + "." + ext
	}
	return base
}
