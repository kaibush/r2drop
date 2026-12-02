import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Maximize2,
  PanelRight,
  RotateCw,
  Save,
  Star,
  Tag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { Album, CopyFormat, ImageItem } from '../../types'
import { copyText, formatBytes, formatDate, formatLink, imageDisplaySrc, triggerDownload } from '../../lib/format'
import { FILE_KIND_STYLES, getFileKind, isTextPreviewable } from '../../lib/fileType'
import { useI18n } from '../../i18n'
import { useToast } from '../../hooks/useToast'
import { FileKindIcon } from '../ui/FileKindIcon'

interface ImageLightboxProps {
  images: ImageItem[]
  currentIndex: number
  albums: Album[]
  onClose: () => void
  onNavigate: (newIndex: number) => void
  onUpdate: (id: string, patch: { filename?: string; album_id?: string; tags?: string[]; starred?: boolean }) => Promise<void>
  onDelete: (img: ImageItem) => void
}

const COPY_FORMATS: { id: CopyFormat; label: string }[] = [
  { id: 'url', label: 'URL' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'html', label: 'HTML' },
  { id: 'bbcode', label: 'BBCode' },
]

const MAX_TEXT_PREVIEW_BYTES = 512 * 1024 // 512 KB cap for smooth browser text preview

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  images,
  currentIndex,
  albums,
  onClose,
  onNavigate,
  onUpdate,
  onDelete,
}) => {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const image = images[currentIndex]

  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const dragStartRef = useRef({ x: 0, y: 0 })

  // Track desktop breakpoint so Inspector mounts once (side panel on desktop, bottom sheet on mobile)
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  )
  const [showInspector, setShowInspector] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  )

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches)
    setIsDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const [copyFmt, setCopyFmt] = useState<CopyFormat>('url')
  const [copiedFmt, setCopiedFmt] = useState<string | null>(null)

  const [editName, setEditName] = useState('')
  const [editAlbum, setEditAlbum] = useState('')
  const [editTags, setEditTags] = useState('')
  const [saving, setSaving] = useState(false)

  // Text / HTML preview state
  const [htmlMode, setHtmlMode] = useState<'preview' | 'code'>('preview')
  const [textContent, setTextContent] = useState<string>('')
  const [textLoading, setTextLoading] = useState(false)
  const [textTruncated, setTextTruncated] = useState(false)

  const kind = image ? getFileKind(image.mime_type, image.extension) : 'file'
  const isImage = kind === 'image'

  useEffect(() => {
    if (!image) return
    setZoom(1)
    setRotation(0)
    setPan({ x: 0, y: 0 })
    setEditName(image.filename)
    setEditAlbum(image.album_id)
    setEditTags((image.tags || []).join(', '))
    setHtmlMode('preview')
    setTextContent('')
    setTextTruncated(false)

    if (!isTextPreviewable(image)) {
      setTextLoading(false)
      return
    }

    if (image.size > MAX_TEXT_PREVIEW_BYTES) {
      setTextTruncated(true)
      setTextLoading(false)
      return
    }

    let cancelled = false
    setTextLoading(true)
    fetch(imageDisplaySrc(image), { credentials: 'include' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((txt) => {
        if (!cancelled) setTextContent(txt)
      })
      .catch(() => {
        if (!cancelled) setTextContent('')
      })
      .finally(() => {
        if (!cancelled) setTextLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [image?.id])

  useEffect(() => {
    if (!image) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      if (e.key === 'Escape') {
        if (showInspector && window.innerWidth < 1024) {
          setShowInspector(false)
        } else {
          onClose()
        }
        return
      }
      if (typing) return
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        onNavigate(currentIndex - 1)
      } else if (e.key === 'ArrowRight' && currentIndex < images.length - 1) {
        onNavigate(currentIndex + 1)
      } else if (isImage && (e.key === '+' || e.key === '=')) {
        setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))
      } else if (isImage && e.key === '-') {
        setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))
      } else if (isImage && e.key === '0') {
        setZoom(1)
        setRotation(0)
        setPan({ x: 0, y: 0 })
      } else if (e.key.toLowerCase() === 'i') {
        setShowInspector((v) => !v)
      } else if (e.key.toLowerCase() === 'd') {
        triggerDownload(image)
      } else if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey) {
        void handleCopy(copyFmt)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [image, isImage, currentIndex, images.length, copyFmt, showInspector, onClose, onNavigate])

  if (!image) return null

  const style = FILE_KIND_STYLES[kind]
  const hasChanges =
    editName.trim() !== image.filename ||
    editAlbum !== image.album_id ||
    editTags.trim() !== (image.tags || []).join(', ')

  const handleCopy = async (fmt: CopyFormat) => {
    const ok = await copyText(formatLink(image, fmt))
    if (ok) {
      setCopiedFmt(fmt)
      toast(t('copySuccess'))
      window.setTimeout(() => setCopiedFmt(null), 1500)
    }
  }

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editName.trim()) return
    setSaving(true)
    try {
      const tagArr = editTags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      await onUpdate(image.id, {
        filename: editName.trim(),
        album_id: editAlbum,
        tags: tagArr,
      })
      toast(t('saved'))
    } finally {
      setSaving(false)
    }
  }

  const handleWheel = (e: React.WheelEvent) => {
    if (!isImage) return
    e.preventDefault()
    const delta = e.deltaY < 0 ? 0.18 : -0.18
    setZoom((z) => {
      const next = Math.max(0.25, Math.min(4, +(z + delta).toFixed(2)))
      if (next <= 1) setPan({ x: 0, y: 0 })
      return next
    })
  }

  const linkPreview = formatLink(image, copyFmt)
  const srcUrl = imageDisplaySrc(image)

  const inspectorBody = (
    <div className="p-4 sm:p-5 space-y-5">
      {/* Quick Copy Links Box */}
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {t('copyLink')}
          </span>
          <div className="flex rounded-lg bg-[var(--bg-elevated)] p-0.5">
            {COPY_FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCopyFmt(f.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  copyFmt === f.id
                    ? 'bg-orange-500 text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-stretch gap-1.5">
          <input
            readOnly
            value={linkPreview}
            onFocus={(e) => e.currentTarget.select()}
            className="font-mono-num min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleCopy(copyFmt)}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-medium text-white shadow-sm hover:bg-orange-400 transition-colors"
          >
            {copiedFmt === copyFmt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Editable Metadata Form */}
      <form onSubmit={handleSaveMeta} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            {t('filename')}
          </label>
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            {t('targetAlbum')}
          </label>
          <select
            value={editAlbum}
            onChange={(e) => setEditAlbum(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
          >
            <option value="">{t('noAlbum')}</option>
            {albums.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Tag className="h-3 w-3" />
            <span>{t('tagsInput')}</span>
          </label>
          <input
            type="text"
            value={editTags}
            onChange={(e) => setEditTags(e.target.value)}
            placeholder="screenshot, html, docs"
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-orange-500 focus:outline-none"
          />
        </div>

        {hasChanges && (
          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-orange-400 transition-colors disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? t('saving') : t('saveChanges')}</span>
          </button>
        )}
      </form>

      {/* Technical Specs */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 p-4 text-xs">
        {isImage && (
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">{t('dimensions')}</span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {image.width > 0 ? `${image.width} × ${image.height} px` : '—'}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-muted)]">{t('fileSize')}</span>
          <span className="font-mono-num text-[var(--text-primary)]">{formatBytes(image.size)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-[var(--text-muted)]">{t('mimeType')}</span>
          <span className="font-mono-num truncate text-[var(--text-primary)]">{image.mime_type}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-muted)]">{t('uploadedAt')}</span>
          <span className="font-mono-num text-[var(--text-primary)]">{formatDate(image.created_at, locale)}</span>
        </div>
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <span className="block text-[var(--text-muted)] mb-1">{t('objectKey')}</span>
          <code className="font-mono-num block break-all rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[11px] text-[var(--text-secondary)]">
            {image.key}
          </code>
        </div>
        {image.sha256 && (
          <div>
            <span className="block text-[var(--text-muted)] mb-1">{t('sha256')}</span>
            <code className="font-mono-num block truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[11px] text-[var(--text-muted)]">
              {image.sha256}
            </code>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => triggerDownload(image)}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <Download className="h-4 w-4" />
          <span>{t('download')}</span>
        </button>
        <button
          type="button"
          onClick={() => onDelete(image)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-500 hover:bg-rose-500 hover:text-white transition-colors"
        >
          <Trash2 className="h-4 w-4" />
          <span>{t('delete')}</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="fixed inset-0 z-[75] flex h-[100dvh] flex-col bg-[#F8F8FA]/97 dark:bg-[#070709]/96 text-[var(--text-primary)] backdrop-blur-2xl animate-fade-in">
      {/* Top Toolbar */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-3 sm:px-4 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="font-mono-num shrink-0 whitespace-nowrap rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
            {currentIndex + 1} / {images.length}
          </span>
          <h3 className="truncate text-sm font-medium text-[var(--text-primary)]">
            {image.filename}
          </h3>
          <span className="hidden md:inline shrink-0 font-mono-num text-xs text-[var(--text-muted)]">
            {isImage && image.width > 0 ? `${image.width}×${image.height} · ` : `.${image.extension} · `}
            {formatBytes(image.size)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {/* Desktop Image zoom/rotate controls */}
          {isImage && (
            <div className="hidden md:flex items-center gap-1">
              <button
                type="button"
                title={t('zoomOut')}
                onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
                className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="font-mono-num w-12 text-center text-xs text-[var(--text-secondary)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                title={t('zoomIn')}
                onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
                className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('resetView')}
                onClick={() => {
                  setZoom(1)
                  setRotation(0)
                  setPan({ x: 0, y: 0 })
                }}
                className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('rotate')}
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
              >
                <RotateCw className="h-4 w-4" />
              </button>
              <div className="mx-1.5 h-5 w-px bg-[var(--border-strong)]" />
            </div>
          )}

          {/* HTML Preview vs Source toggle */}
          {kind === 'html' && !textTruncated && (
            <>
              <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 mr-0.5 sm:mr-1">
                <button
                  type="button"
                  title={t('htmlPreviewMode')}
                  onClick={() => setHtmlMode('preview')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors ${
                    htmlMode === 'preview'
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('htmlPreviewMode')}</span>
                </button>
                <button
                  type="button"
                  title={t('sourceCodeMode')}
                  onClick={() => setHtmlMode('code')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors ${
                    htmlMode === 'code'
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('sourceCodeMode')}</span>
                </button>
              </div>
              <div className="hidden sm:block mx-1 h-5 w-px bg-[var(--border-strong)]" />
            </>
          )}

          {/* Quick Copy button on mobile toolbar */}
          <button
            type="button"
            title={t('copyLink')}
            onClick={() => handleCopy(copyFmt)}
            className="rounded-lg p-2 text-orange-500 hover:bg-orange-500/15 transition-colors lg:hidden"
          >
            {copiedFmt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </button>

          <button
            type="button"
            title={image.starred ? t('unstar') : t('star')}
            onClick={() => onUpdate(image.id, { starred: !image.starred })}
            className={`hidden sm:inline-flex rounded-lg p-2 transition-colors ${
              image.starred
                ? 'text-amber-500 bg-amber-500/15'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-amber-500'
            }`}
          >
            <Star className={`h-4 w-4 ${image.starred ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            title={t('download')}
            onClick={() => triggerDownload(image)}
            className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Download className="h-4 w-4" />
          </button>
          <a
            href={image.public_url || srcUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={t('openOriginal')}
            className="hidden sm:inline-flex rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
          <button
            type="button"
            title={t('inspector')}
            onClick={() => setShowInspector((v) => !v)}
            className={`rounded-lg p-2 transition-colors ${
              showInspector
                ? 'bg-orange-500/15 text-orange-500'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Info className="h-4 w-4 lg:hidden" />
            <PanelRight className="hidden lg:block h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-0.5 rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Preview Stage (always full width on mobile/tablet) */}
        <div
          className="relative flex flex-1 min-w-0 items-center justify-center overflow-hidden p-3 sm:p-6"
          onWheel={handleWheel}
          onMouseDown={(e) => {
            if (!isImage || zoom <= 1) return
            setDragging(true)
            dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }
          }}
          onMouseMove={(e) => {
            if (!dragging) return
            setPan({ x: e.clientX - dragStartRef.current.x, y: e.clientY - dragStartRef.current.y })
          }}
          onMouseUp={() => setDragging(false)}
          onMouseLeave={() => setDragging(false)}
          onDoubleClick={() => {
            if (!isImage) return
            if (zoom === 1) setZoom(2)
            else {
              setZoom(1)
              setPan({ x: 0, y: 0 })
            }
          }}
        >
          {/* Prev / Next Navigation Arrows */}
          {currentIndex > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onNavigate(currentIndex - 1)
              }}
              className="absolute left-2 sm:left-4 z-10 flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/85 text-[var(--text-primary)] shadow-lg backdrop-blur-md hover:bg-[var(--bg-hover)] transition-all"
            >
              <ChevronLeft className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          )}
          {currentIndex < images.length - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onNavigate(currentIndex + 1)
              }}
              className="absolute right-2 sm:right-4 z-10 flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/85 text-[var(--text-primary)] shadow-lg backdrop-blur-md hover:bg-[var(--bg-hover)] transition-all"
            >
              <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          )}

          {/* 1. Image Viewer */}
          {isImage && (
            <div
              className={`relative max-h-[85%] max-w-[94%] sm:max-w-[88%] rounded-xl overflow-hidden shadow-2xl ring-1 ring-[var(--border-subtle)] select-none ${
                image.extension === 'png' || image.extension === 'svg' || image.extension === 'webp'
                  ? 'bg-checkerboard'
                  : ''
              } ${zoom > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'}`}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                transition: dragging ? 'none' : 'transform 160ms cubic-bezier(0.2, 0, 0, 1)',
              }}
            >
              <img
                src={srcUrl}
                alt={image.filename}
                draggable={false}
                className="block max-h-[76dvh] max-w-[92vw] lg:max-w-[80vw] object-contain"
              />
            </div>
          )}

          {/* 2. HTML Interactive Sandboxed Preview OR Source Code */}
          {kind === 'html' && (
            <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 sm:px-4 py-2 text-xs text-[var(--text-muted)]">
                <span className="truncate">{t('sandboxNotice')}</span>
                {htmlMode === 'code' && textContent && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyText(textContent)) toast(t('copySuccess'))
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-orange-500"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{t('copyCode')}</span>
                  </button>
                )}
              </div>
              {textLoading ? (
                <div className="flex flex-1 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
                </div>
              ) : htmlMode === 'preview' && !textTruncated ? (
                <iframe
                  title={image.filename}
                  sandbox="allow-scripts"
                  srcDoc={textContent}
                  className="h-full w-full flex-1 bg-white"
                />
              ) : (
                <pre className="font-mono-num flex-1 overflow-auto p-4 sm:p-5 text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-all sm:break-words">
                  {textTruncated ? `File is larger than 512 KB (${formatBytes(image.size)}). Click "Open Original" or "Download" to inspect.` : textContent}
                </pre>
              )}
            </div>
          )}

          {/* 3. Text / Code / Markdown / JSON Viewer */}
          {kind === 'code' && (
            <div className="flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 sm:px-4 py-2.5">
                <span className="font-mono-num truncate text-xs font-medium text-[var(--text-secondary)]">
                  {image.filename} · {formatBytes(image.size)}
                </span>
                {textContent && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyText(textContent)) toast(t('copySuccess'))
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-orange-500"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t('copyCode')}</span>
                  </button>
                )}
              </div>
              {textLoading ? (
                <div className="flex flex-1 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
                </div>
              ) : (
                <pre className="font-mono-num flex-1 overflow-auto p-3.5 sm:p-5 text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-all sm:break-words">
                  {textTruncated ? `File is larger than 512 KB (${formatBytes(image.size)}). Click "Download" to view locally.` : textContent}
                </pre>
              )}
            </div>
          )}

          {/* 4. Video Player */}
          {kind === 'video' && (
            <div className="max-h-[82dvh] max-w-[94vw] sm:max-w-[85vw] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-black shadow-2xl">
              <video src={srcUrl} controls playsInline className="max-h-[78dvh] max-w-[92vw] sm:max-w-[82vw]" />
            </div>
          )}

          {/* 5. Audio Player */}
          {kind === 'audio' && (
            <div className="flex w-full max-w-md flex-col items-center rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 sm:p-8 text-center shadow-2xl">
              <div className={`mb-5 flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-3xl ${style.badgeBg} ${style.badgeText} ring-1 ${style.ringColor}`}>
                <FileKindIcon kind="audio" className="h-8 w-8 sm:h-10 sm:w-10" />
              </div>
              <h4 className="w-full truncate text-base font-semibold text-[var(--text-primary)]">{image.filename}</h4>
              <p className="mt-1 font-mono-num text-xs text-[var(--text-muted)]">{formatBytes(image.size)}</p>
              <audio src={srcUrl} controls className="mt-6 w-full" />
            </div>
          )}

          {/* 6. PDF Viewer */}
          {kind === 'pdf' && (
            <div className="h-full w-full max-w-5xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
              <iframe title={image.filename} src={srcUrl} className="h-full w-full" />
            </div>
          )}

          {/* 7. Archive / Binary Generic File Card */}
          {(kind === 'archive' || kind === 'file') && (
            <div className="flex w-full max-w-md flex-col items-center rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 sm:p-9 text-center shadow-2xl">
              <div className={`mb-5 flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-3xl ${style.badgeBg} ${style.badgeText} ring-1 ${style.ringColor}`}>
                <FileKindIcon kind={kind} className="h-8 w-8 sm:h-10 sm:w-10" />
              </div>
              <span className={`rounded-md px-2.5 py-0.5 font-mono-num text-xs font-bold uppercase ${style.badgeBg} ${style.badgeText}`}>
                .{image.extension}
              </span>
              <h4 className="mt-3 w-full break-all text-base font-semibold text-[var(--text-primary)]">
                {image.filename}
              </h4>
              <p className="mt-1 font-mono-num text-xs text-[var(--text-muted)]">
                {formatBytes(image.size)} · {image.mime_type}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => triggerDownload(image)}
                  className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 hover:bg-orange-400 transition-colors"
                >
                  <Download className="h-4 w-4" />
                  <span>{t('download')}</span>
                </button>
                <a
                  href={image.public_url || srcUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>{t('openOriginal')}</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Side Inspector (>= 1024px) */}
        {showInspector && isDesktop && (
          <aside className="flex w-96 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 overflow-y-auto">
            {inspectorBody}
          </aside>
        )}

        {/* Mobile / Tablet Bottom Sheet Inspector (< 1024px) */}
        {showInspector && !isDesktop && (
          <div
            className="fixed inset-0 z-30 flex flex-col justify-end bg-black/50 backdrop-blur-xs animate-fade-in"
            onClick={() => setShowInspector(false)}
          >
            <div
              className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl animate-slide-up safe-pb"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-1 w-8 rounded-full bg-[var(--border-strong)]" />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">{t('inspector')}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdate(image.id, { starred: !image.starred })}
                    className={`rounded-lg p-1.5 ${
                      image.starred ? 'text-amber-500 bg-amber-500/15' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <Star className={`h-4 w-4 ${image.starred ? 'fill-current' : ''}`} />
                  </button>
                  <a
                    href={image.public_url || srcUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg p-1.5 text-[var(--text-muted)]"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowInspector(false)}
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto">{inspectorBody}</div>
            </div>
          </div>
        )}
      </div>

      {/* Filmstrip Thumbnails */}
      {images.length > 1 && (
        <div className="flex h-16 shrink-0 items-center justify-center gap-1.5 overflow-x-auto no-scrollbar border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-4 backdrop-blur-md safe-pb">
          {images.slice(Math.max(0, currentIndex - 10), Math.min(images.length, currentIndex + 11)).map((item) => {
            const idx = images.findIndex((x) => x.id === item.id)
            const active = idx === currentIndex
            const itemKind = getFileKind(item.mime_type, item.extension)
            const itemStyle = FILE_KIND_STYLES[itemKind]
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(idx)}
                className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 transition-all ${
                  active
                    ? 'border-orange-500 scale-105 opacity-100 shadow-sm'
                    : 'border-transparent opacity-50 hover:opacity-85'
                }`}
              >
                {itemKind === 'image' ? (
                  <img src={imageDisplaySrc(item)} alt={item.filename} className="h-full w-full object-cover" />
                ) : (
                  <div className={`flex h-full w-full items-center justify-center ${itemStyle.badgeBg} ${itemStyle.badgeText}`}>
                    <FileKindIcon kind={itemKind} className="h-5 w-5" />
                  </div>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
