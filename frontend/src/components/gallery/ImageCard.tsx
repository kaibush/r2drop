import React, { useState } from 'react'
import { Check, Copy, Download, Eye, Star, Trash2 } from 'lucide-react'
import type { CopyFormat, ImageItem } from '../../types'
import { copyText, formatBytes, formatLink, imageDisplaySrc, triggerDownload } from '../../lib/format'
import { FILE_KIND_STYLES, getFileKind } from '../../lib/fileType'
import { useI18n } from '../../i18n'
import { useToast } from '../../hooks/useToast'
import { FileKindIcon } from '../ui/FileKindIcon'

interface ImageCardProps {
  image: ImageItem
  mode: 'masonry' | 'grid'
  selected: boolean
  selectMode: boolean
  defaultCopyFormat: CopyFormat
  onToggleSelect: (id: string, shiftKey: boolean) => void
  onPreview: (img: ImageItem) => void
  onToggleStar: (img: ImageItem) => void
  onDelete: (img: ImageItem) => void
}

export const ImageCard: React.FC<ImageCardProps> = ({
  image,
  mode,
  selected,
  selectMode,
  defaultCopyFormat,
  onToggleSelect,
  onPreview,
  onToggleStar,
  onDelete,
}) => {
  const { t } = useI18n()
  const { toast } = useToast()
  const [loaded, setLoaded] = useState(false)
  const [copied, setCopied] = useState(false)

  const kind = getFileKind(image.mime_type, image.extension)
  const isImage = kind === 'image'
  const style = FILE_KIND_STYLES[kind]

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = await copyText(formatLink(image, defaultCopyFormat))
    if (ok) {
      setCopied(true)
      toast(t('copySuccess'))
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation()
    triggerDownload(image)
  }

  const handleCardClick = (e: React.MouseEvent) => {
    if (selectMode) {
      onToggleSelect(image.id, e.shiftKey)
    } else {
      onPreview(image)
    }
  }

  const aspectRatio =
    mode === 'masonry' && isImage && image.width > 0 && image.height > 0
      ? Math.max(0.6, Math.min(2.2, image.width / image.height))
      : undefined

  return (
    <div
      onClick={handleCardClick}
      className={`group relative cursor-pointer overflow-hidden rounded-2xl border bg-[var(--bg-surface)] transition-all duration-200 ${
        selected
          ? 'border-orange-500 ring-2 ring-orange-500/35'
          : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:shadow-xl hover:shadow-black/10'
      }`}
    >
      {/* Visual Stage */}
      <div
        className={`relative w-full overflow-hidden bg-[var(--bg-elevated)] ${
          !isImage
            ? 'aspect-square sm:aspect-[4/3]'
            : mode === 'grid'
              ? 'aspect-[4/3]'
              : ''
        }`}
        style={aspectRatio ? { aspectRatio: `${aspectRatio}` } : isImage && mode === 'masonry' ? { minHeight: '140px' } : undefined}
      >
        {isImage ? (
          <>
            {!loaded && (
              <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-[var(--bg-elevated)] to-[var(--bg-hover)]" />
            )}
            <img
              src={imageDisplaySrc(image)}
              alt={image.filename}
              loading="lazy"
              decoding="async"
              onLoad={() => setLoaded(true)}
              className={`h-full w-full object-cover transition-all duration-300 ${
                loaded ? 'opacity-100' : 'opacity-0'
              } group-hover:scale-[1.03]`}
            />
          </>
        ) : (
          /* Tactile Editorial Card for HTML, PDF, Video, Audio, Code, Archives & Arbitrary Files */
          <div className={`relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-br ${style.cardTint} px-3 py-3 sm:p-5 text-center`}>
            <div
              className={`flex h-11 w-11 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl ${style.badgeBg} ${style.badgeText} ring-1 ${style.ringColor} shadow-sm transition-transform duration-200 group-hover:scale-105`}
            >
              <FileKindIcon kind={kind} className="h-5 w-5 sm:h-7 sm:w-7" />
            </div>
            <span
              className={`mt-2 sm:mt-3 rounded-md px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase tracking-wider ${style.badgeBg} ${style.badgeText}`}
            >
              .{image.extension || 'file'}
            </span>
            <p className="mt-1.5 sm:mt-2 w-full truncate px-1 text-xs font-semibold leading-tight text-[var(--text-primary)]">
              {image.filename}
            </p>
            <span className="mt-0.5 font-mono-num text-[10px] sm:text-[11px] leading-tight text-[var(--text-muted)]">
              {formatBytes(image.size)}
            </span>
          </div>
        )}

        {/* Top-left selection / format badge + Top-right star / quick-copy on mobile */}
        <div className="absolute top-2 left-2 right-2 sm:top-2.5 sm:left-2.5 sm:right-2.5 flex items-center justify-between pointer-events-none">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {(selectMode || selected) ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleSelect(image.id, e.shiftKey)
                }}
                className={`flex h-6 w-6 items-center justify-center rounded-lg border transition-all ${
                  selected
                    ? 'border-orange-500 bg-orange-500 text-white shadow'
                    : 'border-white/50 bg-black/45 text-transparent hover:border-white backdrop-blur-md'
                }`}
              >
                <Check className="h-3.5 w-3.5 stroke-[3]" />
              </button>
            ) : isImage ? (
              <span className="rounded-md bg-black/55 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold uppercase tracking-wide text-white/90 sm:opacity-0 backdrop-blur-md transition-opacity sm:group-hover:opacity-100">
                {image.extension}
              </span>
            ) : null}
          </div>

          <div className="pointer-events-auto flex items-center gap-1">
            {/* Mobile quick-copy tap button (hidden on desktop where hover bar handles it) */}
            {!selectMode && (
              <button
                type="button"
                title={t('copyLink')}
                onClick={handleCopy}
                className="flex sm:hidden h-7 w-7 items-center justify-center rounded-lg bg-black/45 text-white backdrop-blur-md active:scale-95 transition-transform"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            )}
            {/* Star badge */}
            <button
              type="button"
              title={image.starred ? t('unstar') : t('star')}
              onClick={(e) => {
                e.stopPropagation()
                onToggleStar(image)
              }}
              className={`flex h-7 w-7 items-center justify-center rounded-lg backdrop-blur-md transition-all ${
                image.starred
                  ? 'bg-amber-500/90 text-white opacity-100 shadow-sm'
                  : 'hidden sm:flex bg-black/45 text-white/80 opacity-0 group-hover:opacity-100 hover:bg-black/70 hover:text-amber-400'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${image.starred ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        {/* Desktop hover overlay with quick actions */}
        <div className="pointer-events-none hidden sm:flex absolute inset-x-0 bottom-0 flex-col justify-end bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3 pt-10 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <p className="truncate text-xs font-medium text-white drop-shadow-sm">{image.filename}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-mono-num text-[10px] text-white/75">
              {isImage && image.width > 0 ? `${image.width}×${image.height} · ` : ''}
              {formatBytes(image.size)}
            </span>

            {!selectMode && (
              <div className="pointer-events-auto flex items-center gap-1">
                <button
                  type="button"
                  title={t('copyLink')}
                  onClick={handleCopy}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500 text-white shadow hover:bg-orange-400 transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  title={t('preview')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onPreview(image)
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-white backdrop-blur-md hover:bg-white/25 transition-colors"
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title={t('download')}
                  onClick={handleDownload}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-white backdrop-blur-md hover:bg-white/25 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title={t('delete')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onDelete(image)
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-white backdrop-blur-md hover:bg-rose-500 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
