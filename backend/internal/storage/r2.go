package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/kaibush/r2drop/internal/model"
)

var ErrNotConfigured = errors.New("Cloudflare R2 storage is not configured yet")

type ObjectData struct {
	Body          io.ReadCloser
	ContentType   string
	ContentLength int64
	ETag          string
}

type ConnectionResult struct {
	OK        bool   `json:"ok"`
	Endpoint  string `json:"endpoint"`
	Bucket    string `json:"bucket"`
	LatencyMs int64  `json:"latency_ms"`
	Message   string `json:"message"`
}

// Manager holds the live Cloudflare R2 S3 client and allows hot-reloading configuration.
type Manager struct {
	mu       sync.RWMutex
	cfg      model.R2Settings
	client   *s3.Client
	endpoint string
}

func NewManager() *Manager {
	return &Manager{}
}

// Configure builds a new AWS SDK v2 S3 client targeting Cloudflare R2 (or custom S3 endpoint).
func (m *Manager) Configure(cfg model.R2Settings) error {
	endpoint := ResolveEndpoint(cfg)
	if endpoint == "" || cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" || cfg.Bucket == "" {
		m.mu.Lock()
		m.cfg = cfg
		m.cfg.Configured = false
		m.client = nil
		m.endpoint = endpoint
		m.mu.Unlock()
		return nil
	}

	client, err := buildS3Client(cfg, endpoint)
	if err != nil {
		return err
	}

	cfg.Configured = true
	cfg.HasSecretAccessKey = true
	cfg.PublicURL = strings.TrimRight(strings.TrimSpace(cfg.PublicURL), "/")

	m.mu.Lock()
	m.cfg = cfg
	m.client = client
	m.endpoint = endpoint
	m.mu.Unlock()
	return nil
}

func buildS3Client(cfg model.R2Settings, endpoint string) (*s3.Client, error) {
	awsCfg, err := awsconfig.LoadDefaultConfig(
		context.Background(),
		awsconfig.WithCredentialsProvider(
			credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		),
		awsconfig.WithRegion("auto"),
	)
	if err != nil {
		return nil, err
	}

	usePathStyle := cfg.ForcePathStyle ||
		strings.Contains(endpoint, ".r2.cloudflarestorage.com") ||
		strings.Contains(endpoint, "localhost") ||
		strings.Contains(endpoint, "127.0.0.1")
	client := s3.NewFromConfig(awsCfg, func(o *s3.Options) {
		o.BaseEndpoint = aws.String(endpoint)
		o.UsePathStyle = usePathStyle
		o.RequestChecksumCalculation = aws.RequestChecksumCalculationWhenRequired
		o.ResponseChecksumValidation = aws.ResponseChecksumValidationWhenRequired
	})
	return client, nil
}

func ResolveEndpoint(cfg model.R2Settings) string {
	if ep := strings.TrimRight(strings.TrimSpace(cfg.Endpoint), "/"); ep != "" {
		return ep
	}
	if acc := strings.TrimSpace(cfg.AccountID); acc != "" {
		return fmt.Sprintf("https://%s.r2.cloudflarestorage.com", acc)
	}
	return ""
}

func (m *Manager) IsConfigured() bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.client != nil && m.cfg.Configured
}

func (m *Manager) Settings() model.R2Settings {
	m.mu.RLock()
	defer m.mu.RUnlock()
	cp := m.cfg
	cp.SecretAccessKey = ""
	return cp
}

// PublicURL builds the direct public R2 CDN URL for an object key if a PublicURL domain is configured.
func (m *Manager) PublicURL(key string) string {
	m.mu.RLock()
	base := m.cfg.PublicURL
	m.mu.RUnlock()
	if base == "" {
		return ""
	}
	segments := strings.Split(strings.TrimLeft(key, "/"), "/")
	for i, seg := range segments {
		segments[i] = url.PathEscape(seg)
	}
	return base + "/" + strings.Join(segments, "/")
}

func (m *Manager) PutObject(ctx context.Context, key string, body io.Reader, size int64, contentType string) error {
	m.mu.RLock()
	client := m.client
	bucket := m.cfg.Bucket
	m.mu.RUnlock()
	if client == nil {
		return ErrNotConfigured
	}

	input := &s3.PutObjectInput{
		Bucket:       aws.String(bucket),
		Key:          aws.String(key),
		Body:         body,
		ContentType:  aws.String(contentType),
		CacheControl: aws.String("public, max-age=31536000, immutable"),
	}
	if size >= 0 {
		input.ContentLength = aws.Int64(size)
	}
	_, err := client.PutObject(ctx, input)
	return err
}

func (m *Manager) GetObject(ctx context.Context, key string) (*ObjectData, error) {
	m.mu.RLock()
	client := m.client
	bucket := m.cfg.Bucket
	m.mu.RUnlock()
	if client == nil {
		return nil, ErrNotConfigured
	}

	out, err := client.GetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return nil, err
	}
	ct := "application/octet-stream"
	if out.ContentType != nil && *out.ContentType != "" {
		ct = *out.ContentType
	}
	var length int64
	if out.ContentLength != nil {
		length = *out.ContentLength
	}
	etag := ""
	if out.ETag != nil {
		etag = *out.ETag
	}
	return &ObjectData{
		Body:          out.Body,
		ContentType:   ct,
		ContentLength: length,
		ETag:          etag,
	}, nil
}

func (m *Manager) DeleteObject(ctx context.Context, key string) error {
	m.mu.RLock()
	client := m.client
	bucket := m.cfg.Bucket
	m.mu.RUnlock()
	if client == nil {
		return ErrNotConfigured
	}

	_, err := client.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	})
	return err
}

func (m *Manager) DeleteObjects(ctx context.Context, keys []string) error {
	if len(keys) == 0 {
		return nil
	}
	m.mu.RLock()
	client := m.client
	bucket := m.cfg.Bucket
	m.mu.RUnlock()
	if client == nil {
		return ErrNotConfigured
	}

	objs := make([]types.ObjectIdentifier, 0, len(keys))
	for _, k := range keys {
		objs = append(objs, types.ObjectIdentifier{Key: aws.String(k)})
	}
	_, err := client.DeleteObjects(ctx, &s3.DeleteObjectsInput{
		Bucket: aws.String(bucket),
		Delete: &types.Delete{
			Objects: objs,
			Quiet:   aws.Bool(true),
		},
	})
	return err
}

// TestConnection tests a candidate R2 configuration without persisting it.
func TestConnection(ctx context.Context, cfg model.R2Settings) ConnectionResult {
	endpoint := ResolveEndpoint(cfg)
	res := ConnectionResult{
		Endpoint: endpoint,
		Bucket:   cfg.Bucket,
	}
	if endpoint == "" || cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" || cfg.Bucket == "" {
		res.Message = "Missing required R2 fields (account_id/endpoint, access_key_id, secret_access_key, bucket)"
		return res
	}

	client, err := buildS3Client(cfg, endpoint)
	if err != nil {
		res.Message = err.Error()
		return res
	}

	testCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	start := time.Now()
	_, err = client.HeadBucket(testCtx, &s3.HeadBucketInput{
		Bucket: aws.String(cfg.Bucket),
	})
	res.LatencyMs = time.Since(start).Milliseconds()
	if err != nil {
		res.Message = err.Error()
		return res
	}

	res.OK = true
	res.Message = "Connected to Cloudflare R2 bucket successfully"
	return res
}
