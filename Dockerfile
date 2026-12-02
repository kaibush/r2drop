# Stage 1: Build React + Vite Frontend
FROM node:24-bookworm-slim AS frontend-builder
WORKDIR /web
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Build Static Go Backend
FROM golang:1.27-alpine AS backend-builder
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/r2drop ./cmd/server

# Stage 3: Minimal Production Runtime
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata wget \
    && addgroup -S -g 1000 r2drop \
    && adduser -S -u 1000 -G r2drop r2drop

WORKDIR /app
COPY --from=backend-builder /out/r2drop /app/r2drop
COPY --from=frontend-builder /web/dist /app/web

RUN mkdir -p /app/data && chown -R r2drop:r2drop /app

USER r2drop
ENV R2DROP_HOST=0.0.0.0 \
    R2DROP_PORT=8080 \
    R2DROP_DATA_DIR=/app/data \
    R2DROP_STATIC_DIR=/app/web

EXPOSE 8080
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/api/v1/health || exit 1

ENTRYPOINT ["/app/r2drop"]
