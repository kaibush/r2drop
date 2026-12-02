import React, { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Eye, Star, Trash2 } from 'lucide-react'
import type { CopyFormat, ImageItem, ViewMode } from '../../types'
import { copyText, formatBytes, formatDate, formatLink, imageDisplaySrc, triggerDownload } from '../../lib/format'
import { FILE_KIND_STYLES, getFileKind, isImageItem } from '../../lib/fileType'
import { useI18n } from '../../i18n'
import { useToast } from '../../hooks/useToast'
import { FileKindIcon } from '../ui/FileKindIcon'
import { ImageCard } from './ImageCard'

interface GalleryViewProps {
  images: ImageItem[]
  viewMode: ViewMode
  selectedIds: Set<string>
  selectMode: boolean
  defaultCopyFormat: CopyFormat
  onToggleSelect: (id: string, shiftKey: boolean) => void
  onPreview: (img: ImageItem) => void
  onToggleStar: (img: ImageItem) => void
  onDelete: (img: ImageItem) => void
}

function useColumnCount() {
  const [cols, setCols] = useState(4)
  useEffect(() => {
    const update = () => {
      const w = window.innerWidth
      if (w < 640) setCols(2)
      else if (w < 1024) setCols(3)
      else if (w < 1440) setCols(4)
      else setCols(5)
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return cols
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  images,
  viewMode,
  selectedIds,
  selectMode,
  defaultCopyFormat,
  onToggleSelect,
  onPreview,
  onToggleStar,
  onDelete,
}) => {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const colCount = useColumnCount()

  const masonryColumns = useMemo(() => {
    const cols: ImageItem[][] = Array.from({ length: colCount }, () => [])
    const heights = new Array<number>(colCount).fill(0)

    for (const img of images) {
      let minIdx = 0
      for (let i = 1; i < colCount; i++) {
        if (heights[i] < heights[minIdx]) minIdx = i
      }
      cols[minIdx].push(img)
      const ratio =
        isImageItem(img) && img.width > 0 && img.height > 0
          ? Math.max(0.55, Math.min(2.2, img.width / img.height))
          : 4 / 3
      heights[minIdx] += 1 / ratio
    }
    return cols
  }, [images, colCount])

  if (viewMode === 'list') {
    return (
      <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {selectMode && <th className="w-10 py-3 pl-4"></th>}
                <th className="py-3 pl-4 pr-3">{t('filename')}</th>
                <th className="py-3 px-3 hidden sm:table-cell">{t('dimensions')}</th>
                <th className="py-3 px-3">{t('fileSize')}</th>
                <th className="py-3 px-3 hidden md:table-cell">{t('uploadedAt')}</th>
                <th className="py-3 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {images.map((img) => {
                const isSel = selectedIds.has(img.id)
                const kind = getFileKind(img.mime_type, img.extension)
                const style = FILE_KIND_STYLES[kind]
                return (
                  <tr
                    key={img.id}
                    onClick={(e) => (selectMode ? onToggleSelect(img.id, e.shiftKey) : onPreview(img))}
                    className={`group cursor-pointer transition-colors ${
                      isSel ? 'bg-orange-500/10' : 'hover:bg-[var(--bg-hover)]/60'
                    }`}
                  >
                    {selectMode && (
                      <td className="py-2.5 pl-4">
                        <div
                          className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                            isSel
                              ? 'border-orange-500 bg-orange-500 text-white'
                              : 'border-[var(--border-strong)] bg-transparent text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </div>
                      </td>
                    )}
                    <td className="py-2.5 pl-4 pr-3">
                      <div className="flex items-center gap-3">
                        {kind === 'image' ? (
                          <img
                            src={imageDisplaySrc(img)}
                            alt={img.filename}
                            loading="lazy"
                            className="h-10 w-10 shrink-0 rounded-lg border border-[var(--border-subtle)] object-cover bg-[var(--bg-elevated)]"
                          />
                        ) : (
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] ${style.badgeBg} ${style.badgeText}`}
                          >
                            <FileKindIcon kind={kind} className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-[var(--text-primary)] max-w-[220px] sm:max-w-xs">
                              {img.filename}
                            </span>
                            <span className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-semibold uppercase ${style.badgeBg} ${style.badgeText}`}>
                              {img.extension}
                            </span>
                          </div>
                          <p className="truncate font-mono-num text-[11px] text-[var(--text-muted)] max-w-[240px] sm:max-w-md">
                            {img.key}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-xs text-[var(--text-secondary)] hidden sm:table-cell">
                      {img.width > 0 ? `${img.width} × ${img.height}` : img.mime_type.split(';')[0]}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-xs text-[var(--text-secondary)]">
                      {formatBytes(img.size)}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-xs text-[var(--text-muted)] hidden md:table-cell">
                      {formatDate(img.created_at, locale)}
                    </td>
                    <td className="py-2.5 pl-3 pr-4" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title={t('copyLink')}
                          onClick={async () => {
                            if (await copyText(formatLink(img, defaultCopyFormat))) {
                              toast(t('copySuccess'))
                            }
                          }}
                          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-orange-500/15 hover:text-orange-500 transition-colors"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title={t('preview')}
                          onClick={() => onPreview(img)}
                          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title={t('download')}
                          onClick={() => triggerDownload(img)}
                          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title={img.starred ? t('unstar') : t('star')}
                          onClick={() => onToggleStar(img)}
                          className={`rounded-lg p-1.5 transition-colors ${
                            img.starred
                              ? 'text-amber-500'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-amber-500'
                          }`}
                        >
                          <Star className={`h-4 w-4 ${img.starred ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          title={t('delete')}
                          onClick={() => onDelete(img)}
                          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-rose-500/15 hover:text-rose-500 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  if (viewMode === 'grid') {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-4">
        {images.map((img) => (
          <ImageCard
            key={img.id}
            image={img}
            mode="grid"
            selected={selectedIds.has(img.id)}
            selectMode={selectMode}
            defaultCopyFormat={defaultCopyFormat}
            onToggleSelect={onToggleSelect}
            onPreview={onPreview}
            onToggleStar={onToggleStar}
            onDelete={onDelete}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="flex items-start gap-4">
      {masonryColumns.map((col, idx) => (
        <div key={idx} className="flex flex-1 min-w-0 flex-col gap-4">
          {col.map((img) => (
            <ImageCard
              key={img.id}
              image={img}
              mode="masonry"
              selected={selectedIds.has(img.id)}
              selectMode={selectMode}
              defaultCopyFormat={defaultCopyFormat}
              onToggleSelect={onToggleSelect}
              onPreview={onPreview}
              onToggleStar={onToggleStar}
              onDelete={onDelete}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
