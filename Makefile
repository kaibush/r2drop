.PHONY: help dev-backend dev-frontend test build docker-build docker-up docker-down

help:
	@echo "R2Drop Commands:"
	@echo "  make test          Run Go backend unit & integration tests"
	@echo "  make build         Build frontend + Go binary locally"
	@echo "  make docker-build  Build multi-stage production Docker image"
	@echo "  make docker-up     Start R2Drop via docker compose"
	@echo "  make docker-down   Stop R2Drop container"

dev-backend:
	cd backend && go run ./cmd/server

dev-frontend:
	cd frontend && npm run dev

test:
	cd backend && CGO_ENABLED=0 go test -v ./...
	cd frontend && npm run typecheck

build:
	cd frontend && npm install && npm run build
	cd backend && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o ../bin/r2drop ./cmd/server

docker-build:
	docker build -t r2drop:latest .

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down
