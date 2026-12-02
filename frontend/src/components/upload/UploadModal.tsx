import React, { useEffect, useRef, useState } from 'react'
import { CloudUpload, ImagePlus, Sparkles, Trash2, X } from 'lucide-react'
import type { Album } from '../../types'
import { formatBytes, makePastedFilename } from '../../lib/format'
import { useI18n } from '../../i18n'

interface StagedFile {
  id: string
  file: File
  preview: string
}

interface UploadModalProps {
  open: boolean
  albums: Album[]
  defaultAlbumId?: string
  maxUploadMB: number
  onClose: () => void
  onSubmit: (files: File[], options: { albumId: string; tags: string; convertWebp: boolean; webpQuality: number }) => void
}

export const UploadModal: React.FC<UploadModalProps> = ({
  open,
  albums,
  defaultAlbumId = '',
  maxUploadMB,
  onClose,
  onSubmit,
}) => {
  const { t } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)
  const [staged, setStaged] = useState<StagedFile[]>([])
  const [albumId, setAlbumId] = useState(defaultAlbumId)
  const [tags, setTags] = useState('')
  const [convertWebp, setConvertWebp] = useState(false)
  const [webpQuality, setWebpQuality] = useState(85)
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    setAlbumId(defaultAlbumId)
  }, [defaultAlbumId, open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      const files: File[] = []
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile()
          if (f) {
            files.push(new File([f], makePastedFilename(f.type), { type: f.type }))
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        addFiles(files)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste, true)
    }
  }, [open, onClose])

  useEffect(() => {
    return () => {
      staged.forEach((s) => URL.revokeObjectURL(s.preview))
    }
  }, [])

  const addFiles = (fileList: File[] | FileList) => {
    const arr = Array.from(fileList).filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|svg|ico|bmp)$/i.test(f.name)
    )
    if (arr.length === 0) return
    const next = arr.map((f) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file: f,
      preview: URL.createObjectURL(f),
    }))
    setStaged((prev) => [...prev, ...next])
  }

  const removeItem = (id: string) => {
    setStaged((prev) => {
      const target = prev.find((x) => x.id === id)
      if (target) URL.revokeObjectURL(target.preview)
      return prev.filter((x) => x.id !== id)
    })
  }

  const handleUpload = () => {
    if (staged.length === 0) return
    const files = staged.map((s) => s.file)
    staged.forEach((s) => URL.revokeObjectURL(s.preview))
    setStaged([])
    setTags('')
    onSubmit(files, { albumId, tags, convertWebp, webpQuality: webpQuality / 100 })
    onClose()
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/35 dark:bg-black/70 backdrop-blur-sm p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500/15 text-orange-500">
              <CloudUpload className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('uploadModalTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Dropzone */}
          <div
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              if (e.dataTransfer.files) addFiles(e.dataTransfer.files)
            }}
            className={`group cursor-pointer rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-all ${
              dragOver
                ? 'border-orange-500 bg-orange-500/10'
                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]/60 hover:border-orange-500/60 hover:bg-orange-500/[0.04]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/12 text-orange-500 group-hover:scale-105 transition-transform">
              <ImagePlus className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-[var(--text-primary)]">{t('uploadDropHint')}</p>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              PNG · JPEG · WebP · GIF · AVIF · SVG — Max {maxUploadMB} MB / file
            </p>
          </div>

          {/* Staged Thumbnails */}
          {staged.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {staged.map((item) => (
                <div
                  key={item.id}
                  className="group relative flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2"
                >
                  <img
                    src={item.preview}
                    alt={item.file.name}
                    className="h-11 w-11 shrink-0 rounded-lg object-cover bg-black/20"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[var(--text-primary)]">{item.file.name}</p>
                    <p className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      {formatBytes(item.file.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    className="rounded-md p-1 text-[var(--text-muted)] hover:bg-rose-500/15 hover:text-rose-500 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t('targetAlbum')}
              </label>
              <select
                value={albumId}
                onChange={(e) => setAlbumId(e.target.value)}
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
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t('tagsInput')}
              </label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="design, ui, cover"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Client-side WebP toggle */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-orange-500" />
                <span className="text-sm text-[var(--text-primary)]">{t('convertWebp')}</span>
              </div>
              <input
                type="checkbox"
                checked={convertWebp}
                onChange={(e) => setConvertWebp(e.target.checked)}
                className="h-4 w-4 accent-orange-500 rounded"
              />
            </label>
            {convertWebp && (
              <div className="mt-3 flex items-center gap-3 pt-2 border-t border-[var(--border-subtle)]">
                <span className="text-xs text-[var(--text-secondary)]">{t('webpQuality')}</span>
                <input
                  type="range"
                  min={50}
                  max={98}
                  value={webpQuality}
                  onChange={(e) => setWebpQuality(Number(e.target.value))}
                  className="flex-1 accent-orange-500"
                />
                <span className="font-mono-num text-xs font-medium text-orange-500 w-10 text-right">
                  {webpQuality}%
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-6 py-3.5">
          <span className="text-xs text-[var(--text-muted)]">
            {staged.length > 0 ? `${staged.length} ${t('totalFiles')}` : t('pasteShortcutHint')}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={staged.length === 0}
              onClick={handleUpload}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2 text-sm font-medium text-white shadow-lg shadow-orange-500/20 hover:bg-orange-400 disabled:opacity-40 transition-all"
            >
              <CloudUpload className="h-4 w-4" />
              <span>{t('startUpload')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
