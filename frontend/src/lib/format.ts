import type { CopyFormat, ImageItem } from '../types'
import { withBase } from './base'
import { getFileKind } from './fileType'

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const val = bytes / Math.pow(1024, i)
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[i]}`
}

export function formatDate(iso: string, locale: 'zh' | 'en' = 'zh'): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatLink(img: ImageItem, format: CopyFormat): string {
  const url = img.public_url || `${window.location.origin}${withBase(img.proxy_url)}`
  const label = img.filename.replace(/[\[\]]/g, '')
  const safeAttr = label.replace(/"/g, '&quot;')
  const kind = getFileKind(img.mime_type, img.extension)

  if (format === 'url') return url

  if (kind === 'image') {
    switch (format) {
      case 'markdown':
        return `![${label}](${url})`
      case 'html':
        return `<img src="${url}" alt="${safeAttr}" />`
      case 'bbcode':
        return `[img]${url}[/img]`
    }
  }

  switch (format) {
    case 'markdown':
      return `[${label}](${url})`
    case 'html':
      if (kind === 'video') return `<video src="${url}" controls></video>`
      if (kind === 'audio') return `<audio src="${url}" controls></audio>`
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${safeAttr}</a>`
    case 'bbcode':
      return `[url=${url}]${label}[/url]`
    default:
      return url
  }
}

export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.focus()
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(ta)
  return ok
}

export function triggerDownload(img: ImageItem) {
  const a = document.createElement('a')
  a.href = withBase(img.download_url)
  a.download = img.filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

export function imageDisplaySrc(img: ImageItem): string {
  // Prefer proxy_url inside the app for guaranteed zero-CORS preview even before R2 custom domain is active,
  // or public_url if custom domain is configured. Using proxy_url always works reliably.
  return withBase(img.proxy_url || img.public_url)
}

export function makePastedFilename(mime: string): string {
  const extMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
    'image/bmp': 'bmp',
  }
  const ext = extMap[mime] || 'png'
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `paste-${stamp}.${ext}`
}

/**
 * Optionally converts PNG/JPEG/BMP files to WebP in-browser using Canvas before uploading to R2.
 * Animated GIFs and SVGs are left untouched to preserve animation/vectors.
 */
export async function maybeConvertToWebP(file: File, quality = 0.85): Promise<File> {
  const convertible = ['image/png', 'image/jpeg', 'image/bmp']
  if (!convertible.includes(file.type)) {
    return file
  }
  try {
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality)
    )
    if (!blob || blob.size >= file.size) {
      return file
    }
    const newName = file.name.replace(/\.[^.]+$/, '') + '.webp'
    return new File([blob], newName, { type: 'image/webp', lastModified: Date.now() })
  } catch {
    return file
  }
}

export function passwordStrength(pw: string): 0 | 1 | 2 | 3 {
  if (!pw) return 0
  let score = 0
  if (pw.length >= 8) score++
  if (pw.length >= 12) score++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++
  if (/[0-9]/.test(pw)) score++
  if (/[^A-Za-z0-9]/.test(pw)) score++
  if (score <= 2) return 1
  if (score <= 3) return 2
  return 3
}
