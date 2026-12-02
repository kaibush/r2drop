import type { ImageItem } from '../types'

export type FileKind = 'image' | 'html' | 'video' | 'audio' | 'pdf' | 'code' | 'archive' | 'file'

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg', 'ico', 'bmp'])
const HTML_EXTS = new Set(['html', 'htm'])
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'mkv', 'm4v'])
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'])
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'bz2', 'xz'])
const CODE_EXTS = new Set([
  'md', 'txt', 'json', 'xml', 'yaml', 'yml', 'csv', 'css', 'js', 'mjs', 'cjs',
  'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'sh', 'sql', 'toml', 'ini', 'log',
])

export function getFileKind(mimeType = '', extension = ''): FileKind {
  const ext = extension.toLowerCase().replace(/^\./, '')
  const mime = mimeType.toLowerCase().split(';')[0].trim()

  if (IMAGE_EXTS.has(ext) || mime.startsWith('image/')) return 'image'
  if (HTML_EXTS.has(ext) || mime === 'text/html' || mime === 'application/xhtml+xml') return 'html'
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (VIDEO_EXTS.has(ext) || mime.startsWith('video/')) return 'video'
  if (AUDIO_EXTS.has(ext) || mime.startsWith('audio/')) return 'audio'
  if (ARCHIVE_EXTS.has(ext)) return 'archive'
  if (
    CODE_EXTS.has(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/javascript' ||
    mime === 'application/xml'
  ) {
    return 'code'
  }
  return 'file'
}

export function isImageItem(item: Pick<ImageItem, 'mime_type' | 'extension'>): boolean {
  return getFileKind(item.mime_type, item.extension) === 'image'
}

export function isImageFileObj(file: File): boolean {
  const ext = file.name.includes('.') ? file.name.split('.').pop() || '' : ''
  return getFileKind(file.type, ext) === 'image'
}

export function isTextPreviewable(item: Pick<ImageItem, 'mime_type' | 'extension'>): boolean {
  const k = getFileKind(item.mime_type, item.extension)
  return k === 'html' || k === 'code'
}

export interface FileKindStyle {
  badgeBg: string
  badgeText: string
  cardTint: string
  ringColor: string
}

export const FILE_KIND_STYLES: Record<FileKind, FileKindStyle> = {
  image: {
    badgeBg: 'bg-orange-500/15',
    badgeText: 'text-orange-500',
    cardTint: 'from-orange-500/15 via-transparent to-transparent',
    ringColor: 'ring-orange-500/20',
  },
  html: {
    badgeBg: 'bg-orange-500/15',
    badgeText: 'text-orange-500',
    cardTint: 'from-orange-500/20 via-amber-500/8 to-transparent',
    ringColor: 'ring-orange-500/25',
  },
  pdf: {
    badgeBg: 'bg-rose-500/15',
    badgeText: 'text-rose-500',
    cardTint: 'from-rose-500/20 via-pink-500/8 to-transparent',
    ringColor: 'ring-rose-500/25',
  },
  video: {
    badgeBg: 'bg-violet-500/15',
    badgeText: 'text-violet-500',
    cardTint: 'from-violet-500/20 via-purple-500/8 to-transparent',
    ringColor: 'ring-violet-500/25',
  },
  audio: {
    badgeBg: 'bg-sky-500/15',
    badgeText: 'text-sky-500',
    cardTint: 'from-sky-500/20 via-cyan-500/8 to-transparent',
    ringColor: 'ring-sky-500/25',
  },
  code: {
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-500',
    cardTint: 'from-emerald-500/20 via-teal-500/8 to-transparent',
    ringColor: 'ring-emerald-500/25',
  },
  archive: {
    badgeBg: 'bg-amber-500/15',
    badgeText: 'text-amber-500',
    cardTint: 'from-amber-500/20 via-yellow-500/8 to-transparent',
    ringColor: 'ring-amber-500/25',
  },
  file: {
    badgeBg: 'bg-slate-500/15',
    badgeText: 'text-slate-400',
    cardTint: 'from-slate-500/15 via-slate-500/5 to-transparent',
    ringColor: 'ring-slate-500/25',
  },
}
