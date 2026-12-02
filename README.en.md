<div align="center">

# R2Drop

**A Modern, Self-Hosted Open-Source Image Host Powered by Cloudflare R2**

Global `Ctrl+V` Paste Upload · Editorial Masonry Gallery & Cinema Lightbox · First-Run Setup + Login Rate Limiting · Single-Container Docker Deployment

[简体中文](README.md) | **English**

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)
[![Go](https://img.shields.io/badge/Backend-Go%201.24+-00ADD8.svg)](backend/)
[![React](https://img.shields.io/badge/Frontend-React%2019%20+%20Tailwind%20v4-61DAFB.svg)](frontend/)
[![Docker](https://img.shields.io/badge/Deploy-Docker%20Ready-2496ED.svg)](Dockerfile)

<br />

<img src="docs/screenshots/gallery-dark.png" alt="R2Drop Dark Studio Masonry Gallery" width="100%" />

</div>

---

## ✨ Screenshots

![Lightbox Preview & Inspector](docs/screenshots/lightbox-preview.png)

![Light Gallery Theme](docs/screenshots/gallery-light.png)

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/setup-wizard.png" alt="First-Run Setup Wizard" />
      <br />
      <sub>Interactive First-Run Setup Wizard</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/login-ratelimit.png" alt="Login Rate Limiting & Lockout" />
      <br />
      <sub>Multi-Layer Login Rate Limiting & Countdown</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/screenshots/settings-r2.png" alt="Cloudflare R2 Settings & Connection Test" width="82%" />
      <br />
      <sub>Live Cloudflare R2 Configuration & Connection Tester</sub>
    </td>
  </tr>
</table>

---

## ✨ Key Features

- **⚡ Zero-Friction Uploading**: Global `Ctrl+V` / `Cmd+V` clipboard paste upload, full-viewport drag & drop, floating live Upload Queue Tray with instant 1-click Copy (`URL` / `Markdown`), and optional browser-side WebP conversion.
- **🖼️ Editorial Gallery & Lightbox**: Balanced Masonry Waterfall, Uniform Grid, and Detailed List views; Cinema Lightbox with zoom/pan/rotate, thumbnail filmstrip, metadata inspector, and reliable attachment downloads.
- **🔐 Security First**: Interactive first-run admin setup (permanently locked once initialized), Argon2id password hashing, AES-256-GCM encrypted R2 credentials, multi-layer login rate limiting & brute-force lockout, and revocable Personal API Tokens (`r2d_...`).
- **🐳 Minimal Single-Container Deployment**: Decoupled React 19 + TypeScript SPA & Go REST API compiled into a single ~65 MB Alpine Docker image with pure-Go SQLite (WAL mode).

---

## 🚀 Quick Start

```bash
git clone https://github.com/kaibush/r2drop.git
cd r2drop
docker compose up -d --build
```

Open `http://localhost:8080`, complete the initial setup wizard, connect your Cloudflare R2 bucket, and press `Ctrl+V` anywhere to upload!

For full environment variable reference, see [.env.example](.env.example).

---

## 📄 License

MIT License — see [LICENSE](LICENSE).
