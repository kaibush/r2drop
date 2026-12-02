import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckSquare,
  CloudUpload,
  Copy,
  Folder,
  FolderInput,
  FolderPlus,
  Globe,
  Grid2x2,
  Images,
  Inbox,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { copyText, formatBytes, formatLink, maybeConvertToWebP } from '../lib/format'
import { getFileKind, isImageFileObj } from '../lib/fileType'
import type { TranslationKey } from '../i18n'
import type {
  Album,
  CopyFormat,
  GalleryStats,
  ImageItem,
  SortOption,
  UploadTask,
  User,
  ViewMode,
} from '../types'
import { useI18n } from '../i18n'
import { useTheme } from '../hooks/useTheme'
import { useToast } from '../hooks/useToast'
import { useGlobalPaste } from '../hooks/useGlobalPaste'
import { useGlobalDragDrop } from '../hooks/useGlobalDragDrop'
import { BrandLogo } from '../components/ui/BrandLogo'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DropOverlay } from '../components/upload/DropOverlay'
import { UploadModal } from '../components/upload/UploadModal'
import { UploadTray } from '../components/upload/UploadTray'
import { GalleryView } from '../components/gallery/GalleryView'
import { ImageLightbox } from '../components/lightbox/ImageLightbox'
import { AlbumModal } from '../components/settings/AlbumModal'

interface GalleryPageProps {
  user: User
  siteTitle: string
  r2Configured: boolean
  maxUploadMB: number
  defaultCopyFormat: CopyFormat
  onOpenSettings: () => void
  onLogout: () => void
}

type NavScope = { type: 'all' } | { type: 'starred' } | { type: 'uncategorized' } | { type: 'album'; id: string }

const CATEGORY_FILTERS: { id: string; labelKey: TranslationKey }[] = [
  { id: 'all', labelKey: 'allFormats' },
  { id: 'image', labelKey: 'catImage' },
  { id: 'html', labelKey: 'catHtml' },
  { id: 'document', labelKey: 'catDocument' },
  { id: 'video', labelKey: 'catVideo' },
  { id: 'audio', labelKey: 'catAudio' },
  { id: 'archive', labelKey: 'catArchive' },
]

export const GalleryPage: React.FC<GalleryPageProps> = ({
  user,
  siteTitle,
  r2Configured,
  maxUploadMB,
  defaultCopyFormat,
  onOpenSettings,
  onLogout,
}) => {
  const { t, locale, toggleLocale } = useI18n()
  const { theme, toggleTheme } = useTheme()
  const { toast } = useToast()

  const searchRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lastSelectedIdxRef = useRef<number | null>(null)

  // Navigation & Filtering
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [scope, setScope] = useState<NavScope>({ type: 'all' })
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [formatFilter, setFormatFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<SortOption>('newest')
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('r2drop_view')
    return saved === 'grid' || saved === 'list' ? saved : 'masonry'
  })

  // Data
  const [images, setImages] = useState<ImageItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [albums, setAlbums] = useState<Album[]>([])
  const [stats, setStats] = useState<GalleryStats | null>(null)

  // Selection & Modals
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [moveMenuOpen, setMoveMenuOpen] = useState(false)
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)

  const [albumModalOpen, setAlbumModalOpen] = useState(false)
  const [editingAlbum, setEditingAlbum] = useState<Album | null>(null)
  const [confirmState, setConfirmState] = useState<{
    open: boolean
    title: string
    message: string
    loading?: boolean
    action: () => Promise<void>
  }>({ open: false, title: '', message: '', action: async () => {} })

  // Upload Queue
  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([])

  // Debounce search query
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 260)
    return () => window.clearTimeout(id)
  }, [query])

  // Keyboard "/" shortcut to focus search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || lightboxIdx !== null || uploadModalOpen) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxIdx, uploadModalOpen])

  const changeViewMode = (m: ViewMode) => {
    setViewMode(m)
    localStorage.setItem('r2drop_view', m)
  }

  const refreshSidebarMeta = useCallback(async () => {
    try {
      const [albRes, stRes] = await Promise.all([api.listAlbums(), api.getStats()])
      setAlbums(albRes.albums)
      setStats(stRes)
    } catch {
      // Non-fatal
    }
  }, [])

  const fetchImages = useCallback(
    async (targetPage: number, append: boolean) => {
      if (append) setLoadingMore(true)
      else setLoading(true)

      try {
        const res = await api.listImages({
          q: debouncedQuery || undefined,
          album_id:
            scope.type === 'album'
              ? scope.id
              : scope.type === 'uncategorized'
                ? 'uncategorized'
                : undefined,
          starred: scope.type === 'starred' ? true : undefined,
          format: formatFilter !== 'all' ? formatFilter : undefined,
          sort: sortBy,
          page: targetPage,
          page_size: 40,
        })
        setImages((prev) => (append ? [...prev, ...res.images] : res.images))
        setTotal(res.total)
        setPage(res.page)
        setHasMore(res.has_more)
      } catch (err) {
        toast(err instanceof ApiError ? err.message : 'Failed to load images', 'error')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [debouncedQuery, scope, formatFilter, sortBy, toast]
  )

  useEffect(() => {
    void refreshSidebarMeta()
  }, [refreshSidebarMeta])

  useEffect(() => {
    setSelectedIds(new Set())
    void fetchImages(1, false)
  }, [fetchImages])

  // Core concurrent upload dispatcher (used by Ctrl+V paste, Drag & Drop, and UploadModal)
  const enqueueUploads = useCallback(
    async (
      rawFiles: File[],
      options?: { albumId?: string; tags?: string; convertWebp?: boolean; webpQuality?: number }
    ) => {
      if (rawFiles.length === 0) return
      if (!r2Configured) {
        toast(t('r2SetupBanner'), 'error')
        return
      }

      const targetAlbum =
        options?.albumId !== undefined
          ? options.albumId
          : scope.type === 'album'
            ? scope.id
            : ''

      const newTasks: UploadTask[] = rawFiles.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: isImageFileObj(file) ? URL.createObjectURL(file) : '',
        filename: file.name,
        size: file.size,
        progress: 0,
        status: 'queued',
      }))

      setUploadTasks((prev) => [...newTasks, ...prev])

      // Process up to 3 files concurrently
      const queue = [...newTasks]
      const concurrency = Math.min(3, queue.length)
      let successCount = 0

      const worker = async () => {
        while (queue.length > 0) {
          const task = queue.shift()
          if (!task) break

          setUploadTasks((prev) =>
            prev.map((x) => (x.id === task.id ? { ...x, status: 'uploading', progress: 5 } : x))
          )

          try {
            let fileToUpload = task.file
            if (options?.convertWebp) {
              fileToUpload = await maybeConvertToWebP(task.file, options.webpQuality ?? 0.85)
            }

            const img = await api.uploadImage(fileToUpload, {
              album_id: targetAlbum,
              tags: options?.tags,
              onProgress: (pct) => {
                setUploadTasks((prev) =>
                  prev.map((x) => (x.id === task.id ? { ...x, progress: pct } : x))
                )
              },
            })

            successCount += 1
            setUploadTasks((prev) =>
              prev.map((x) =>
                x.id === task.id
                  ? { ...x, status: 'done', progress: 100, filename: img.filename, size: img.size, result: img }
                  : x
              )
            )

            // Prepend immediately if it matches current view scope & category filter
            const matchesScope =
              scope.type === 'all' ||
              (scope.type === 'uncategorized' && !img.album_id) ||
              (scope.type === 'album' && img.album_id === scope.id)
            const kind = getFileKind(img.mime_type, img.extension)
            const matchesFormat =
              formatFilter === 'all' ||
              formatFilter === img.extension ||
              formatFilter === kind ||
              (formatFilter === 'document' && (kind === 'pdf' || kind === 'code'))
            if (matchesScope && !debouncedQuery && matchesFormat) {
              setImages((prev) => [img, ...prev])
              setTotal((n) => n + 1)
            }
          } catch (err) {
            const msg = err instanceof ApiError ? err.message : 'Upload failed'
            setUploadTasks((prev) =>
              prev.map((x) => (x.id === task.id ? { ...x, status: 'error', error: msg } : x))
            )
            toast(msg, 'error')
          }
        }
      }

      await Promise.all(Array.from({ length: concurrency }, () => worker()))
      if (successCount > 0) {
        void refreshSidebarMeta()
      }
    },
    [r2Configured, scope, debouncedQuery, formatFilter, toast, t, refreshSidebarMeta]
  )

  // Global Ctrl+V / Cmd+V clipboard paste upload (disabled while UploadModal owns paste)
  const handleGlobalFiles = useCallback(
    (files: File[]) => {
      void enqueueUploads(files)
    },
    [enqueueUploads]
  )

  useGlobalPaste(!uploadModalOpen && lightboxIdx === null, handleGlobalFiles)
  const isDraggingOver = useGlobalDragDrop(!uploadModalOpen && lightboxIdx === null, handleGlobalFiles)

  // Selection logic with Shift-click range selection
  const handleToggleSelect = (id: string, shiftKey: boolean) => {
    const idx = images.findIndex((x) => x.id === id)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (shiftKey && lastSelectedIdxRef.current !== null && idx !== -1) {
        const [start, end] =
          lastSelectedIdxRef.current < idx
            ? [lastSelectedIdxRef.current, idx]
            : [idx, lastSelectedIdxRef.current]
        for (let i = start; i <= end; i++) {
          next.add(images[i].id)
        }
      } else if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
    if (idx !== -1) lastSelectedIdxRef.current = idx
  }

  const handleToggleStar = async (img: ImageItem) => {
    try {
      const res = await api.updateImage(img.id, { starred: !img.starred })
      setImages((prev) => {
        if (scope.type === 'starred' && !res.image.starred) {
          return prev.filter((x) => x.id !== img.id)
        }
        return prev.map((x) => (x.id === img.id ? res.image : x))
      })
      void refreshSidebarMeta()
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to update', 'error')
    }
  }

  const handleUpdateImage = async (
    id: string,
    patch: { filename?: string; album_id?: string; tags?: string[]; starred?: boolean }
  ) => {
    const res = await api.updateImage(id, patch)
    setImages((prev) => prev.map((x) => (x.id === id ? res.image : x)))
    void refreshSidebarMeta()
  }

  const askDeleteImage = (img: ImageItem) => {
    setConfirmState({
      open: true,
      title: t('confirmDeleteTitle'),
      message: `${img.filename} — ${t('confirmDeleteMsg')}`,
      action: async () => {
        await api.deleteImage(img.id)
        setImages((prev) => {
          const next = prev.filter((x) => x.id !== img.id)
          if (lightboxIdx !== null) {
            if (next.length === 0) setLightboxIdx(null)
            else if (lightboxIdx >= next.length) setLightboxIdx(next.length - 1)
          }
          return next
        })
        setTotal((n) => Math.max(0, n - 1))
        setSelectedIds((prev) => {
          const next = new Set(prev)
          next.delete(img.id)
          return next
        })
        void refreshSidebarMeta()
      },
    })
  }

  const askBatchDelete = () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    setConfirmState({
      open: true,
      title: `${t('batchDelete')} (${ids.length})`,
      message: t('confirmBatchDeleteMsg'),
      action: async () => {
        await api.batchDeleteImages(ids)
        setImages((prev) => prev.filter((x) => !selectedIds.has(x.id)))
        setTotal((n) => Math.max(0, n - ids.length))
        setSelectedIds(new Set())
        setSelectMode(false)
        void refreshSidebarMeta()
      },
    })
  }

  const handleBatchMove = async (albumId: string) => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    setMoveMenuOpen(false)
    try {
      await api.batchMoveImages(ids, albumId)
      toast(t('saved'))
      setSelectedIds(new Set())
      setSelectMode(false)
      void fetchImages(1, false)
      void refreshSidebarMeta()
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to move', 'error')
    }
  }

  const handleBatchCopy = async (fmt: CopyFormat) => {
    const chosen = images.filter((img) => selectedIds.has(img.id))
    const text = chosen.map((img) => formatLink(img, fmt)).join('\n')
    if (await copyText(text)) {
      toast(`${t('copySuccess')} (${chosen.length})`)
    }
  }

  const handleSaveAlbum = async (payload: { name: string; description: string; color: string }) => {
    if (editingAlbum) {
      await api.updateAlbum(editingAlbum.id, payload)
    } else {
      await api.createAlbum(payload)
    }
    toast(t('saved'))
    void refreshSidebarMeta()
  }

  const askDeleteAlbum = (alb: Album) => {
    setConfirmState({
      open: true,
      title: `${t('confirmDeleteAlbumTitle')} "${alb.name}"`,
      message: t('confirmDeleteAlbumMsg'),
      action: async () => {
        await api.deleteAlbum(alb.id)
        if (scope.type === 'album' && scope.id === alb.id) {
          setScope({ type: 'all' })
        }
        void refreshSidebarMeta()
      },
    })
  }

  const runConfirmAction = async () => {
    setConfirmState((prev) => ({ ...prev, loading: true }))
    try {
      await confirmState.action()
      setConfirmState((prev) => ({ ...prev, open: false, loading: false }))
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Operation failed', 'error')
      setConfirmState((prev) => ({ ...prev, loading: false }))
    }
  }

  const activeAlbumName =
    scope.type === 'album' ? albums.find((a) => a.id === scope.id)?.name : undefined

  const hasActiveFilters = Boolean(debouncedQuery || formatFilter !== 'all')

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between px-4 border-b border-[var(--border-subtle)]">
        <BrandLogo title={siteTitle} />
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Upload Button + Paste hint */}
      <div className="p-4">
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false)
            setUploadModalOpen(true)
          }}
          className="group flex w-full items-center justify-between rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 hover:brightness-105 transition-all"
        >
          <span className="inline-flex items-center gap-2">
            <CloudUpload className="h-4 w-4" />
            <span>{t('uploadImages')}</span>
          </span>
          <kbd className="rounded-md bg-black/20 px-1.5 py-0.5 font-mono-num text-[10px] font-medium text-white/90">
            Ctrl+V
          </kbd>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 space-y-6">
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => {
              setScope({ type: 'all' })
              setSidebarOpen(false)
            }}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
              scope.type === 'all'
                ? 'bg-orange-500/14 text-orange-500'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Images className="h-4 w-4" />
              <span>{t('allImages')}</span>
            </span>
            <span className="font-mono-num text-xs opacity-75">{stats?.total_images ?? 0}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setScope({ type: 'starred' })
              setSidebarOpen(false)
            }}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
              scope.type === 'starred'
                ? 'bg-orange-500/14 text-orange-500'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Star className="h-4 w-4" />
              <span>{t('starred')}</span>
            </span>
            <span className="font-mono-num text-xs opacity-75">{stats?.starred_count ?? 0}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setScope({ type: 'uncategorized' })
              setSidebarOpen(false)
            }}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
              scope.type === 'uncategorized'
                ? 'bg-orange-500/14 text-orange-500'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Inbox className="h-4 w-4" />
              <span>{t('uncategorized')}</span>
            </span>
          </button>
        </div>

        {/* Albums */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('albums')}
            </span>
            <button
              type="button"
              title={t('newAlbum')}
              onClick={() => {
                setEditingAlbum(null)
                setAlbumModalOpen(true)
              }}
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-orange-500 transition-colors"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-0.5">
            {albums.map((alb) => {
              const active = scope.type === 'album' && scope.id === alb.id
              return (
                <div
                  key={alb.id}
                  className={`group flex items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors ${
                    active
                      ? 'bg-orange-500/14 text-orange-500 font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setScope({ type: 'album', id: alb.id })
                      setSidebarOpen(false)
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: alb.color || '#F97316' }}
                    />
                    <span className="truncate">{alb.name}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <div className="hidden group-hover:flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAlbum(alb)
                          setAlbumModalOpen(true)
                        }}
                        className="rounded p-1 hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => askDeleteAlbum(alb)}
                        className="rounded p-1 hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="font-mono-num text-xs opacity-70 group-hover:hidden">
                      {alb.image_count}
                    </span>
                  </div>
                </div>
              )
            })}
            {albums.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setEditingAlbum(null)
                  setAlbumModalOpen(true)
                }}
                className="flex w-full items-center gap-2 rounded-xl border border-dashed border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-muted)] hover:border-orange-500/50 hover:text-orange-500 transition-colors"
              >
                <Folder className="h-3.5 w-3.5" />
                <span>{t('newAlbum')}</span>
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Storage Stats & User Footer */}
      <div className="border-t border-[var(--border-subtle)] p-3.5 space-y-3">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--text-secondary)]">{t('storageUsed')}</span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                r2Configured ? 'text-emerald-500' : 'text-amber-500'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${r2Configured ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              {r2Configured ? 'R2' : 'OFF'}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono-num text-base font-semibold text-[var(--text-primary)]">
              {formatBytes(stats?.total_size ?? 0)}
            </span>
            <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
              +{stats?.month_uploads ?? 0} {t('thisMonth')}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Settings className="h-4 w-4" />
            <span className="truncate">{t('settings')}</span>
          </button>
          <button
            type="button"
            onClick={toggleLocale}
            title={locale === 'zh' ? 'English' : '中文'}
            className="inline-flex sm:hidden items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? 'EN' : '中'}</span>
          </button>
          <button
            type="button"
            title={`${t('logout')} (${user.username})`}
            onClick={onLogout}
            className="rounded-xl p-2 text-[var(--text-muted)] hover:bg-rose-500/12 hover:text-rose-500 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={() => setSidebarOpen(false)}
        >
          <aside
            className="w-68 max-w-[82vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-strong)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Sticky Header */}
        <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-xl">
          <div className="flex h-14 sm:h-16 items-center gap-2 sm:gap-3 px-3 sm:px-6">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setSidebarOpen(true)}
              className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Search Input */}
            <div className="relative flex-1 min-w-0 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-7 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-orange-500 focus:outline-none transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Sort (desktop) */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="hidden md:block rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] focus:border-orange-500 focus:outline-none"
              >
                <option value="newest">{t('sortNewest')}</option>
                <option value="oldest">{t('sortOldest')}</option>
                <option value="size_desc">{t('sortLargest')}</option>
                <option value="size_asc">{t('sortSmallest')}</option>
                <option value="name">{t('sortName')}</option>
              </select>

              {/* View Mode Switcher (desktop) */}
              <div className="hidden md:flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                <button
                  type="button"
                  title="Masonry"
                  onClick={() => changeViewMode('masonry')}
                  className={`rounded-lg p-1.5 transition-colors ${
                    viewMode === 'masonry'
                      ? 'bg-orange-500/15 text-orange-500'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Grid"
                  onClick={() => changeViewMode('grid')}
                  className={`rounded-lg p-1.5 transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-orange-500/15 text-orange-500'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Grid2x2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="List"
                  onClick={() => changeViewMode('list')}
                  className={`rounded-lg p-1.5 transition-colors ${
                    viewMode === 'list'
                      ? 'bg-orange-500/15 text-orange-500'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>

              {/* Batch Select Toggle */}
              <button
                type="button"
                aria-label={t('selectMode')}
                onClick={() => {
                  setSelectMode((v) => !v)
                  setSelectedIds(new Set())
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border p-2 sm:px-3 sm:py-2 text-xs font-medium transition-all ${
                  selectMode
                    ? 'border-orange-500 bg-orange-500/15 text-orange-500'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CheckSquare className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">{selectMode ? t('exitSelect') : t('selectMode')}</span>
              </button>

              {/* Locale (desktop/tablet; moved to sidebar drawer on mobile for search room) */}
              <button
                type="button"
                onClick={toggleLocale}
                className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? 'EN' : '中文'}</span>
              </button>
              <button
                type="button"
                aria-label="Toggle theme"
                onClick={toggleTheme}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Sub-bar: Title + Mobile Sort/View + Scrollable Category Pills */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 border-t border-[var(--border-subtle)] px-3 sm:px-6 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {scope.type === 'all'
                    ? t('allImages')
                    : scope.type === 'starred'
                      ? t('starred')
                      : scope.type === 'uncategorized'
                        ? t('uncategorized')
                        : activeAlbumName || t('albums')}
                </h2>
                <span className="font-mono-num shrink-0 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                  {total}
                </span>
              </div>

              {/* Mobile Sort + Grid/List Switcher */}
              <div className="flex md:hidden items-center gap-1.5 shrink-0">
                <select
                  aria-label="Sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-secondary)] focus:border-orange-500 focus:outline-none"
                >
                  <option value="newest">{t('sortNewest')}</option>
                  <option value="oldest">{t('sortOldest')}</option>
                  <option value="size_desc">{t('sortLargest')}</option>
                  <option value="size_asc">{t('sortSmallest')}</option>
                  <option value="name">{t('sortName')}</option>
                </select>
                <button
                  type="button"
                  aria-label="Switch view"
                  onClick={() => changeViewMode(viewMode === 'list' ? 'masonry' : 'list')}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                >
                  {viewMode === 'list' ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 md:pb-0">
              {CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFormatFilter(cat.id)}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs sm:text-[11px] font-semibold tracking-wide transition-colors ${
                    formatFilter === cat.id
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t(cat.labelKey)}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Main Gallery Body */}
        <main className="flex-1 p-3 sm:p-6 pb-24 lg:pb-6">
          {/* Unconfigured R2 Banner */}
          {!r2Configured && (
            <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-5 py-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500 mt-0.5" />
                <p className="text-sm text-[var(--text-primary)]">{t('r2SetupBanner')}</p>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="shrink-0 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-black hover:bg-amber-400 transition-colors"
              >
                {t('goToSettings')}
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[4/3] animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                />
              ))}
            </div>
          ) : images.length === 0 ? (
            <div className="flex min-h-[60vh] flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/50 px-6 py-16 text-center">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void enqueueUploads(Array.from(e.target.files))
                  e.target.value = ''
                }}
              />

              {hasActiveFilters ? (
                <>
                  <Search className="h-10 w-10 text-[var(--text-muted)] mb-4" />
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {t('noSearchMatch')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setFormatFilter('all')
                    }}
                    className="mt-4 rounded-xl border border-[var(--border-strong)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    {t('clearFilters')}
                  </button>
                </>
              ) : (
                <>
                  <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-500/12 text-orange-500">
                    <Upload className="h-8 w-8" />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                    {t('emptyGalleryTitle')}
                  </h3>
                  <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">
                    {t('emptyGallerySub')}
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 hover:bg-orange-400 transition-all"
                    >
                      <CloudUpload className="h-4 w-4" />
                      <span>{t('chooseFiles')}</span>
                    </button>
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
                      <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono-num font-semibold text-[var(--text-primary)]">
                        Ctrl + V
                      </kbd>
                      <span>{t('pasteShortcutHint')}</span>
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              <GalleryView
                images={images}
                viewMode={viewMode}
                selectedIds={selectedIds}
                selectMode={selectMode}
                defaultCopyFormat={defaultCopyFormat}
                onToggleSelect={handleToggleSelect}
                onPreview={(img) => {
                  const idx = images.findIndex((x) => x.id === img.id)
                  if (idx !== -1) setLightboxIdx(idx)
                }}
                onToggleStar={handleToggleStar}
                onDelete={askDeleteImage}
              />

              {hasMore && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void fetchImages(page + 1, true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{t('loadMore')}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Floating Upload Action Button */}
      {!selectMode && uploadTasks.length === 0 && (
        <button
          type="button"
          aria-label={t('uploadImages')}
          onClick={() => setUploadModalOpen(true)}
          className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-xl shadow-orange-500/35 active:scale-95 transition-transform lg:hidden"
        >
          <CloudUpload className="h-6 w-6" />
        </button>
      )}

      {/* Floating Batch Action Bar */}
      {selectMode && selectedIds.size > 0 && (
        <div className="fixed bottom-4 inset-x-3 sm:inset-x-auto sm:left-1/2 z-50 sm:-translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3 sm:px-4 py-2.5 shadow-2xl backdrop-blur-xl animate-slide-up">
          <span className="font-mono-num text-xs font-semibold text-orange-500 px-1.5">
            {t('selectedCount')} {selectedIds.size}
          </span>
          <div className="h-4 w-px bg-[var(--border-strong)]" />
          <button
            type="button"
            onClick={() => setSelectedIds(new Set(images.map((x) => x.id)))}
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {t('selectAll')}
          </button>
          <button
            type="button"
            onClick={() => handleBatchCopy(defaultCopyFormat)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-orange-500/15 hover:text-orange-500"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{t('batchCopy')}</span>
          </button>

          {/* Move to Album Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoveMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <FolderInput className="h-3.5 w-3.5" />
              <span>{t('batchMove')}</span>
            </button>
            {moveMenuOpen && (
              <div className="absolute bottom-full mb-2 left-0 w-44 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => handleBatchMove('')}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Inbox className="h-3.5 w-3.5" />
                  <span>{t('uncategorized')}</span>
                </button>
                {albums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => handleBatchMove(alb.id)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: alb.color }} />
                    <span className="truncate">{alb.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={askBatchDelete}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500 hover:text-white transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('batchDelete')}</span>
          </button>
        </div>
      )}

      {/* Overlays & Modals */}
      <DropOverlay visible={isDraggingOver} />

      <UploadModal
        open={uploadModalOpen}
        albums={albums}
        defaultAlbumId={scope.type === 'album' ? scope.id : ''}
        maxUploadMB={maxUploadMB}
        onClose={() => setUploadModalOpen(false)}
        onSubmit={(files, opts) => void enqueueUploads(files, opts)}
      />

      <UploadTray
        tasks={uploadTasks}
        defaultCopyFormat={defaultCopyFormat}
        onClearFinished={() =>
          setUploadTasks((prev) => {
            prev
              .filter((x) => x.status === 'done' || x.status === 'error')
              .forEach((x) => {
                if (x.previewUrl) URL.revokeObjectURL(x.previewUrl)
              })
            return prev.filter((x) => x.status === 'queued' || x.status === 'uploading')
          })
        }
        onDismissTask={(id) =>
          setUploadTasks((prev) => {
            const found = prev.find((x) => x.id === id)
            if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl)
            return prev.filter((x) => x.id !== id)
          })
        }
        onPreviewResult={(task) => {
          if (!task.result) return
          const idx = images.findIndex((x) => x.id === task.result!.id)
          if (idx !== -1) setLightboxIdx(idx)
        }}
      />

      {lightboxIdx !== null && (
        <ImageLightbox
          images={images}
          currentIndex={lightboxIdx}
          albums={albums}
          onClose={() => setLightboxIdx(null)}
          onNavigate={(idx) => setLightboxIdx(idx)}
          onUpdate={handleUpdateImage}
          onDelete={askDeleteImage}
        />
      )}

      <AlbumModal
        open={albumModalOpen}
        editing={editingAlbum}
        onClose={() => setAlbumModalOpen(false)}
        onSave={handleSaveAlbum}
      />

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        loading={confirmState.loading}
        onConfirm={runConfirmAction}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  )
}
