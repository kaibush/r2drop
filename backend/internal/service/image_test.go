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
	meta, err := InspectImage(data, "screenshot.png", 5*1024*1024)
	if err != nil {
		t.Fatalf("InspectImage failed: %v", err)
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

func TestInspectSVGAndRejectText(t *testing.T) {
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"><rect width="240" height="120"/></svg>`)
	meta, err := InspectImage(svg, "logo.svg", 1024*1024)
	if err != nil {
		t.Fatalf("SVG should be allowed: %v", err)
	}
	if meta.MimeType != "image/svg+xml" || meta.Width != 240 || meta.Height != 120 {
		t.Fatalf("unexpected SVG metadata: %+v", meta)
	}

	if _, err := InspectImage([]byte("hello plain text"), "readme.txt", 1024*1024); err == nil {
		t.Fatal("expected plain text to be rejected")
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
