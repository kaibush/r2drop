package handler_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kaibush/r2drop/internal/config"
	"github.com/kaibush/r2drop/internal/database"
	"github.com/kaibush/r2drop/internal/handler"
	"github.com/kaibush/r2drop/internal/model"
	"github.com/kaibush/r2drop/internal/ratelimit"
	"github.com/kaibush/r2drop/internal/router"
	"github.com/kaibush/r2drop/internal/storage"
)

// fakeS3Server implements the minimal S3 HTTP endpoints used by AWS SDK v2 (HeadBucket, PutObject, GetObject, DeleteObject).
func newFakeS3Server() (*httptest.Server, map[string][]byte, *sync.Mutex) {
	var mu sync.Mutex
	objects := make(map[string][]byte)
	contentTypes := make(map[string]string)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := strings.TrimPrefix(r.URL.Path, "/")
		parts := strings.SplitN(path, "/", 2)
		if len(parts) == 1 {
			if r.Method == http.MethodHead {
				w.WriteHeader(http.StatusOK)
				return
			}
		}
		key := ""
		if len(parts) == 2 {
			key = parts[1]
		}

		mu.Lock()
		defer mu.Unlock()
		switch r.Method {
		case http.MethodPut:
			body, _ := io.ReadAll(r.Body)
			objects[key] = body
			contentTypes[key] = r.Header.Get("Content-Type")
			w.Header().Set("ETag", `"test-etag"`)
			w.WriteHeader(http.StatusOK)
		case http.MethodGet:
			data, ok := objects[key]
			if !ok {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			if ct := contentTypes[key]; ct != "" {
				w.Header().Set("Content-Type", ct)
			}
			w.Header().Set("ETag", `"test-etag"`)
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(data)
		case http.MethodDelete:
			delete(objects, key)
			delete(contentTypes, key)
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	return srv, objects, &mu
}

func makePNGBytes() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 64, 48))
	img.Set(0, 0, color.RGBA{R: 255, G: 120, B: 20, A: 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func TestEndToEndAuthRateLimitAndR2Upload(t *testing.T) {
	s3Srv, objects, mu := newFakeS3Server()
	defer s3Srv.Close()

	dataDir := t.TempDir()
	cfg := &config.Config{
		Host:                "127.0.0.1",
		Port:                0,
		DataDir:             dataDir,
		SecretKey:           bytes.Repeat([]byte("k"), 32),
		SessionTTL:          time.Hour,
		MaxUploadBytes:      10 * 1024 * 1024,
		LoginWindowLimit:    20,
		LoginWindowDuration: time.Minute,
		LoginMaxFailures:    3,
		LoginLockoutPeriod:  time.Minute,
	}

	db, err := database.Open(dataDir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	store := storage.NewManager()
	lg := ratelimit.NewLoginGuard(cfg.LoginWindowLimit, cfg.LoginWindowDuration, cfg.LoginMaxFailures, cfg.LoginLockoutPeriod)
	defer lg.Close()
	sg := ratelimit.NewSlidingWindow(10, time.Minute)
	defer sg.Close()
	apiLim := ratelimit.NewSlidingWindow(200, time.Minute)
	defer apiLim.Close()

	h := handler.New(cfg, db, store, lg, sg)
	appSrv := httptest.NewServer(router.New(cfg, db, h, apiLim))
	defer appSrv.Close()

	// 1. Before setup, status reports initialized=false
	resp, err := http.Get(appSrv.URL + "/api/v1/auth/status")
	if err != nil {
		t.Fatal(err)
	}
	var st map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&st)
	resp.Body.Close()
	if st["initialized"] != false {
		t.Fatalf("expected initialized=false, got %+v", st)
	}

	// 2. Complete initial setup with admin account + R2 config pointing to fake S3 server
	setupPayload := map[string]any{
		"username":     "admin",
		"display_name": "Admin",
		"password":     "SuperSecret123!",
		"r2": model.R2Settings{
			Endpoint:        s3Srv.URL,
			AccessKeyID:     "test-ak",
			SecretAccessKey: "test-sk",
			Bucket:          "r2drop-bucket",
			ForcePathStyle:  true,
		},
	}
	bodyBytes, _ := json.Marshal(setupPayload)
	resp, err = http.Post(appSrv.URL+"/api/v1/auth/setup", "application/json", bytes.NewReader(bodyBytes))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusCreated {
		b, _ := io.ReadAll(resp.Body)
		t.Fatalf("setup failed (%d): %s", resp.StatusCode, string(b))
	}
	cookies := resp.Cookies()
	resp.Body.Close()
	if len(cookies) == 0 {
		t.Fatal("expected session cookie on setup")
	}

	// 3. Second setup attempt must be rejected with 409
	resp, _ = http.Post(appSrv.URL+"/api/v1/auth/setup", "application/json", bytes.NewReader(bodyBytes))
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 on second setup, got %d", resp.StatusCode)
	}
	resp.Body.Close()

	// 4. Test login brute-force lockout (3 failed attempts -> 429)
	badLogin := []byte(`{"username":"admin","password":"wrong-password"}`)
	for i := 0; i < 2; i++ {
		resp, _ = http.Post(appSrv.URL+"/api/v1/auth/login", "application/json", bytes.NewReader(badLogin))
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("attempt %d expected 401, got %d", i+1, resp.StatusCode)
		}
		resp.Body.Close()
	}
	resp, _ = http.Post(appSrv.URL+"/api/v1/auth/login", "application/json", bytes.NewReader(badLogin))
	if resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("3rd failed login expected 429 lockout, got %d", resp.StatusCode)
	}
	if resp.Header.Get("Retry-After") == "" {
		t.Fatal("expected Retry-After header on 429")
	}
	resp.Body.Close()

	// 5. Upload PNG using authenticated cookie from setup
	var formBuf bytes.Buffer
	mw := multipart.NewWriter(&formBuf)
	fw, _ := mw.CreateFormFile("file", "clipboard-shot.png")
	pngData := makePNGBytes()
	_, _ = fw.Write(pngData)
	_ = mw.Close()

	req, _ := http.NewRequest(http.MethodPost, appSrv.URL+"/api/v1/images", &formBuf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	for _, c := range cookies {
		req.AddCookie(c)
	}
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusCreated {
		b, _ := io.ReadAll(resp.Body)
		t.Fatalf("upload failed (%d): %s", resp.StatusCode, string(b))
	}
	var upResp struct {
		Image model.Image `json:"image"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&upResp)
	resp.Body.Close()

	if upResp.Image.Width != 64 || upResp.Image.Height != 48 {
		t.Fatalf("expected 64x48 image, got %dx%d", upResp.Image.Width, upResp.Image.Height)
	}

	mu.Lock()
	storedCount := len(objects)
	mu.Unlock()
	if storedCount != 1 {
		t.Fatalf("expected 1 object in R2 mock, got %d", storedCount)
	}

	// 6. Preview via /i/{id} and Download via /api/v1/images/{id}/download
	resp, err = http.Get(appSrv.URL + "/i/" + upResp.Image.ID)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("proxy raw preview failed: %v status=%d", err, resp.StatusCode)
	}
	gotBytes, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if !bytes.Equal(gotBytes, pngData) {
		t.Fatal("downloaded preview bytes do not match uploaded PNG")
	}

	resp, err = http.Get(appSrv.URL + "/api/v1/images/" + upResp.Image.ID + "/download")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("download failed: %v status=%d", err, resp.StatusCode)
	}
	if !strings.Contains(resp.Header.Get("Content-Disposition"), "attachment;") {
		t.Fatalf("expected attachment Content-Disposition, got %q", resp.Header.Get("Content-Disposition"))
	}
	resp.Body.Close()

	// 7. Delete image and confirm R2 object is removed
	delReq, _ := http.NewRequest(http.MethodDelete, appSrv.URL+"/api/v1/images/"+upResp.Image.ID, nil)
	for _, c := range cookies {
		delReq.AddCookie(c)
	}
	resp, err = http.DefaultClient.Do(delReq)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("delete failed: %v status=%d", err, resp.StatusCode)
	}
	resp.Body.Close()

	mu.Lock()
	storedCount = len(objects)
	mu.Unlock()
	if storedCount != 0 {
		t.Fatalf("expected 0 objects in R2 after delete, got %d", storedCount)
	}

	// 8. Upload an HTML file and verify MIME detection, CSP sandbox on proxy, and category filtering
	var htmlForm bytes.Buffer
	hmw := multipart.NewWriter(&htmlForm)
	hfw, _ := hmw.CreateFormFile("file", "demo-page.html")
	_, _ = hfw.Write([]byte("<!DOCTYPE html><html><body><h1>Hello R2Drop</h1></body></html>"))
	_ = hmw.Close()

	hReq, _ := http.NewRequest(http.MethodPost, appSrv.URL+"/api/v1/images", &htmlForm)
	hReq.Header.Set("Content-Type", hmw.FormDataContentType())
	for _, c := range cookies {
		hReq.AddCookie(c)
	}
	resp, err = http.DefaultClient.Do(hReq)
	if err != nil || resp.StatusCode != http.StatusCreated {
		b, _ := io.ReadAll(resp.Body)
		t.Fatalf("html upload failed (%d): %s", resp.StatusCode, string(b))
	}
	var htmlUp struct {
		Image model.Image `json:"image"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&htmlUp)
	resp.Body.Close()
	if htmlUp.Image.Extension != "html" || !strings.HasPrefix(htmlUp.Image.MimeType, "text/html") {
		t.Fatalf("unexpected html metadata: %+v", htmlUp.Image)
	}

	// Proxy serve of HTML must include CSP sandbox header
	resp, err = http.Get(appSrv.URL + "/i/" + htmlUp.Image.ID)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("html proxy failed: %v status=%d", err, resp.StatusCode)
	}
	if !strings.Contains(resp.Header.Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("expected CSP sandbox header on HTML proxy, got %q", resp.Header.Get("Content-Security-Policy"))
	}
	resp.Body.Close()

	// Filter by format=html returns the uploaded HTML file
	listReq, _ := http.NewRequest(http.MethodGet, appSrv.URL+"/api/v1/images?format=html", nil)
	for _, c := range cookies {
		listReq.AddCookie(c)
	}
	resp, err = http.DefaultClient.Do(listReq)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("list html failed: %v", err)
	}
	var listRes struct {
		Total int `json:"total"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&listRes)
	resp.Body.Close()
	if listRes.Total != 1 {
		t.Fatalf("expected 1 html item in filtered list, got %d", listRes.Total)
	}
}
