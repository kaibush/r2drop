<div align="center">

# R2Drop

**基于 Cloudflare R2 的现代开源图床与全格式文件托管平台**

全局 `Ctrl+V` 极速粘贴上传 · 支持图片 / HTML / PDF / 音视频 / 压缩包任意格式直传与在线预览 · 首次初始化向导 + 登录限流防爆破 · Docker 单镜像开箱即用

**简体中文** | [English](README.en.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)
[![Go](https://img.shields.io/badge/Backend-Go%201.24+-00ADD8.svg)](backend/)
[![React](https://img.shields.io/badge/Frontend-React%2019%20+%20Tailwind%20v4-61DAFB.svg)](frontend/)
[![Docker](https://img.shields.io/badge/Deploy-Docker%20Ready-2496ED.svg)](Dockerfile)

<br />

<img src="docs/screenshots/gallery-dark.png" alt="R2Drop 深色暗房瀑布流画廊与实时上传托盘" width="100%" />

</div>

---

## ✨ 界面预览

### 沉浸式 Lightbox 大图检视与一键复制
支持滚轮缩放、拖拽平移、旋转、透明棋盘格底纹、底部缩略图胶片条、在线修改文件名/相册/标签、多格式一键复制（`URL` / `Markdown` / `HTML` / `BBCode`）与强制附件原图下载。

![Lightbox 大图预览与检视器](docs/screenshots/lightbox-preview.png)

### 浅色画廊主题
内置深色暗房（Dark Studio）与浅色画廊（Light Gallery）双主题，支持中 / 英双语即时切换。

![浅色画廊模式](docs/screenshots/gallery-light.png)

### 初始化向导、登录限流防爆破与 R2 连通测试
<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/setup-wizard.png" alt="首次运行初始化向导" />
      <br />
      <sub>首次运行两步初始化向导（自定义管理员账号密码 + R2 配置）</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/login-ratelimit.png" alt="登录限流与防爆破倒计时锁定" />
      <br />
      <sub>多层登录限流 + 连续错误自动锁定与实时倒计时</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/screenshots/settings-r2.png" alt="Cloudflare R2 设置与一键连通测试" width="82%" />
      <br />
      <sub>Cloudflare R2 在线热更新配置与实时延迟检测（无需重启容器）</sub>
    </td>
  </tr>
</table>

---

## 🚀 核心特性

- **⚡ 零摩擦极速上传**
  - **全局 `Ctrl+V` / `Cmd+V` 粘贴上传**：在画廊任意位置直接粘贴系统截图或剪贴板图片，并发直传 Cloudflare R2。
  - **全屏毛玻璃拖拽上传**：将单张或多张图片拖入浏览器任意区域即可松手上传。
  - **右下角实时上传队列托盘**：显示缩略图与实时上传进度，上传完成立即支持一键复制 `URL` / `Markdown`。
  - **可选客户端 WebP 压缩**：上传弹窗支持浏览器端自动转为 WebP 并调节质量，节省流量与存储空间。
- **🖼️ 现代画廊与管理体验**
  - **三视图自由切换**：自适应 **瀑布流（Masonry）**、**均匀网格（Grid）**、**明细列表（List）**。
  - **全能大图预览（Lightbox）**：滚轮缩放、拖拽、旋转、快捷键导航（`←/→`、`Esc`、`C` 复制、`D` 下载、`I` 详情）、底部缩略图条与右侧元信息检视器。
  - **灵活检索与批量管理**：自定义相册分类、收藏、格式筛选（PNG/JPG/WebP/GIF/SVG/AVIF）、`/` 快捷搜索、Shift 区间多选、批量复制链接、批量移动相册与批量删除。
  - **稳定直链与原图下载**：支持自定义 R2 公开域名（CDN / `r2.dev`），未配置域名时自动回退至内置 `/i/:id` 代理直链；点击下载走 `Content-Disposition: attachment` 强制保存原图。
- **🔐 安全与限流设计**
  - **首次运行初始化**：首次启动自定义管理员账号密码，完成后事务级永久锁定初始化接口（`409 Conflict`）。
  - **多层登录限流与防爆破**：单 IP 滑动窗口限流 + `(IP, 用户名)` 及纯 IP 双维度失败次数累计锁定，返回标准 `X-RateLimit-*` 与 `Retry-After` 响应头，前端自动渲染倒计时。
  - **强加密存储**：密码采用 **Argon2id** 加盐哈希；JWT 会话存储在 `HttpOnly; SameSite=Lax` Cookie；R2 `Secret Access Key` 使用 **AES-256-GCM** 加密落盘；SVG 代理输出附带 `CSP sandbox` 防止 XSS。
  - **个人 API 令牌**：支持生成与吊销 `r2d_...` API Key，轻松对接 **PicGo / Typora / ShareX / cURL**。
- **🐳 单容器轻量化部署**
  - Go 静态编译 + 纯 Go SQLite（WAL 模式，无 CGO）+ 内嵌 React SPA，最终 Alpine 镜像仅约 **65 MB**，无需外置数据库。

---

## 🏗️ 架构设计

采用 **「开发期前后端完全分离，生产期单容器一体化交付」** 的现代自托管架构：

```
┌──────────────────────────────────────────────────────────┐
│                 Single Docker Container                  │
│                                                          │
│   Browser (React 19 + TypeScript + Tailwind CSS v4 SPA)  │
│        │  REST JSON (/api/v1/*) & Multipart 上传          │
│        ▼                                                 │
│   Go API Server (Chi Router + 登录限流 + Argon2id 鉴权)    │
│        ├──► SQLite (WAL) /app/data/r2drop.db             │
│        │      • 管理员账号、相册、图片元数据与尺寸索引       │
│        │      • AES-256-GCM 加密的 R2 凭证与 API 令牌      │
│        └──► Cloudflare R2 (AWS SDK for Go v2 S3 API)     │
│               • 支持自定义 CDN 域名或内置 /i/:id 代理直链   │
└──────────────────────────────────────────────────────────┘
```

---

## 🐳 Docker 快速部署

### 方式一：Docker Compose（推荐）

```bash
git clone https://github.com/kaibush/r2drop.git
cd r2drop
docker compose up -d --build
```

启动后浏览器打开 `http://localhost:8080`：
1. 根据**初始化向导**设置你自己的管理员账号与密码；
2. 填入 **Cloudflare R2** 凭证（也可先跳过，进入后在「系统设置 → Cloudflare R2 存储」随时配置并测试连通）；
3. 回到画廊，直接按 `Ctrl+V` 粘贴截图即可体验极速上传！

### 方式二：Docker Run

```bash
docker build -t r2drop:latest .

docker run -d \
  --name r2drop \
  --restart unless-stopped \
  -p 8080:8080 \
  -v $(pwd)/data:/app/data \
  r2drop:latest
```

---

## ☁️ Cloudflare R2 配置指南

1. 登录 **Cloudflare 控制台 → R2 对象存储**，新建一个存储桶（例如 `r2drop-media`）。
2. 进入 **R2 → 管理 R2 API 令牌 → 创建 API 令牌**：
   - 权限选择 **对象读和写（Object Read & Write）**，并限定到目标存储桶；
   - 记录生成的 **Access Key ID**、**Secret Access Key** 以及右侧栏显示的 **Account ID**。
3. *（推荐）* 在该存储桶设置中绑定自定义公开域名（如 `https://img.yourdomain.com`）或开启 `r2.dev` 公开访问。
4. 在 R2Drop **系统设置 → Cloudflare R2 存储** 填写上述信息并点击 **测试 R2 连接**，显示绿色延迟后保存即可。
   - 即使暂未绑定自定义公开域名，R2Drop 也会自动提供内置 `/i/:id` 代理直链用于预览与引用。

---

## 🔌 API 与 PicGo / cURL 接入

在 **系统设置 → API 令牌** 中生成 `r2d_...` 令牌后，即可通过命令行或第三方客户端上传：

```bash
curl -X POST http://localhost:8080/api/v1/images \
  -H "X-API-Key: r2d_your_api_token" \
  -F "file=@./screenshot.png" \
  -F "tags=docs,cover"
```

返回示例：
```json
{
  "url": "https://img.example.com/2026/12/a1b2c3d4e5-screenshot.png",
  "image": {
    "id": "...",
    "filename": "screenshot.png",
    "width": 1920,
    "height": 1080,
    "size": 184320,
    "public_url": "https://img.example.com/2026/12/a1b2c3d4e5-screenshot.png",
    "download_url": "/api/v1/images/.../download"
  }
}
```

---

## ⚙️ 环境变量说明

完整配置项参见 [.env.example](.env.example)，常用变量如下：

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `R2DROP_PORT` | `8080` | 服务监听端口 |
| `R2DROP_DATA_DIR` | `./data` | SQLite 数据库与自动密钥持久化目录 |
| `R2DROP_TRUST_PROXY` | `false` | 位于 Nginx / Caddy / Cloudflare Tunnel 之后时设为 `true`，确保真实 IP 限流 |
| `R2DROP_COOKIE_SECURE` | `false` | 全站 HTTPS 部署时建议设为 `true` |
| `R2DROP_MAX_UPLOAD_MB` | `25` | 单张图片最大上传体积（MB） |
| `R2DROP_LOGIN_RATE_LIMIT` | `10` | 登录接口单 IP 窗口内最大请求数 |
| `R2DROP_LOGIN_RATE_WINDOW_SEC` | `60` | 登录限流滑动窗口时长（秒） |
| `R2DROP_LOGIN_MAX_FAILURES` | `5` | 连续密码错误触发临时锁定的次数阈值 |
| `R2DROP_LOGIN_LOCKOUT_SEC` | `900` | 登录防爆破锁定时长（默认 15 分钟） |

---

## 💻 本地开发

```bash
# 终端 1：启动 Go 后端 API（默认监听 :8080）
cd backend && go run ./cmd/server

# 终端 2：启动 Vite 前端开发服务器（:5173，自动代理 /api 与 /i 到 :8080）
cd frontend && npm install && npm run dev
```

运行测试：
```bash
make test
```

---

## 📄 开源协议

基于 [MIT License](LICENSE) 开源。
