package service

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"
)

func makeTestPNG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{R: 249, G: 115, B: 22, A: 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func TestInspectPNG(t *testing.T) {
	data := makeTestPNG(120, 80)
	meta, err := InspectFile(data, "screenshot.png", 5*1024*1024)
	if err != nil {
		t.Fatalf("InspectFile failed: %v", err)
	}
	if meta.MimeType != "image/png" || meta.Extension != "png" {
		t.Fatalf("unexpected mime/ext: %s / %s", meta.MimeType, meta.Extension)
	}
	if meta.Width != 120 || meta.Height != 80 {
		t.Fatalf("expected 120x80, got %dx%d", meta.Width, meta.Height)
	}
	if len(meta.SHA256) != 64 {
		t.Fatalf("invalid sha256: %s", meta.SHA256)
	}
}

func TestInspectSVGAndGeneralFiles(t *testing.T) {
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><rect width="240" height="120"/></svg>`)
	meta, err := InspectFile(svg, "logo.svg", 1024*1024)
	if err != nil {
		t.Fatalf("SVG should be allowed: %v", err)
	}
	if meta.MimeType != "image/svg+xml" || meta.Width != 240 || meta.Height != 120 {
		t.Fatalf("unexpected SVG metadata: %+v", meta)
	}

	html := []byte(`<!DOCTYPE html><html><body><h1>Demo</h1></body></html>`)
	hMeta, err := InspectFile(html, "landing.html", 1024*1024)
	if err != nil {
		t.Fatalf("HTML should be allowed: %v", err)
	}
	if !strings.HasPrefix(hMeta.MimeType, "text/html") || hMeta.Extension != "html" {
		t.Fatalf("unexpected HTML metadata: %+v", hMeta)
	}

	jsonBytes := []byte(`{"hello":"world"}`)
	jMeta, err := InspectFile(jsonBytes, "config.json", 1024*1024)
	if err != nil {
		t.Fatalf("JSON should be allowed: %v", err)
	}
	if !strings.HasPrefix(jMeta.MimeType, "application/json") || jMeta.Extension != "json" {
		t.Fatalf("unexpected JSON metadata: %+v", jMeta)
	}

	pdfBytes := []byte("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
	pMeta, err := InspectFile(pdfBytes, "manual.pdf", 1024*1024)
	if err != nil {
		t.Fatalf("PDF should be allowed: %v", err)
	}
	if pMeta.MimeType != "application/pdf" || pMeta.Extension != "pdf" {
		t.Fatalf("unexpected PDF metadata: %+v", pMeta)
	}

	if _, err := InspectFile(nil, "empty.bin", 1024); err != ErrEmptyFile {
		t.Fatalf("expected ErrEmptyFile, got %v", err)
	}
}

func TestBuildObjectKey(t *testing.T) {
	key := BuildObjectKey("{yyyy}/{mm}/{shortid}-{filename}.{ext}", "My Photo (Final).PNG", "png")
	if !strings.HasSuffix(key, "-my-photo-final.png") {
		t.Fatalf("unexpected key: %s", key)
	}
	if strings.Contains(key, "..") || strings.HasPrefix(key, "/") {
		t.Fatalf("unsafe key: %s", key)
	}
}
