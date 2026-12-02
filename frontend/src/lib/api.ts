import type {
  Album,
  APIToken,
  AppSettings,
  AuthStatus,
  GalleryStats,
  ImageItem,
  R2Settings,
  R2TestResult,
  SortOption,
  User,
} from '../types'
import { withBase } from './base'

export class ApiError extends Error {
  status: number
  retryAfterSeconds?: number
  remainingAttempts?: number
  lockedOut?: boolean

  constructor(
    message: string,
    status: number,
    extra?: { retryAfterSeconds?: number; remainingAttempts?: number; lockedOut?: boolean }
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.retryAfterSeconds = extra?.retryAfterSeconds
    this.remainingAttempts = extra?.remainingAttempts
    this.lockedOut = extra?.lockedOut
  }
}

function normalizeErrorText(raw: string, status: number): string {
  const trimmed = (raw || '').trim()
  if (!trimmed || /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) {
    return `Upload / gateway error (HTTP ${status}) — please check R2 credentials and bucket settings`
  }
  return trimmed
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(withBase(url), {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  })

  const text = await res.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: normalizeErrorText(text, res.status) }
    }
  }

  if (!res.ok) {
    const retryHeader = res.headers.get('Retry-After')
    const retryAfter =
      typeof data.retry_after_seconds === 'number'
        ? data.retry_after_seconds
        : retryHeader
          ? parseInt(retryHeader, 10)
          : undefined
    throw new ApiError(
      (typeof data.error === 'string' && data.error) || `Request failed (${res.status})`,
      res.status,
      {
        retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
        remainingAttempts: typeof data.remaining_attempts === 'number' ? data.remaining_attempts : undefined,
        lockedOut: Boolean(data.locked_out),
      }
    )
  }

  return data as T
}

export const api = {
  // Auth & Setup
  getAuthStatus: () => request<AuthStatus>('/api/v1/auth/status'),

  setup: (payload: {
    username: string
    display_name?: string
    password: string
    site_title?: string
    r2?: R2Settings
  }) =>
    request<{ user: User; r2_configured: boolean }>('/api/v1/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (username: string, password: string) =>
    request<{ user: User; r2_configured: boolean }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () => request<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),

  changePassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean }>('/api/v1/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ current_password, new_password }),
    }),

  updateProfile: (display_name: string) =>
    request<{ user: User }>('/api/v1/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ display_name }),
    }),

  // Stats
  getStats: () => request<GalleryStats>('/api/v1/stats'),

  // Images
  listImages: (params: {
    q?: string
    album_id?: string
    format?: string
    starred?: boolean
    sort?: SortOption
    page?: number
    page_size?: number
  }) => {
    const qs = new URLSearchParams()
    if (params.q) qs.set('q', params.q)
    if (params.album_id) qs.set('album_id', params.album_id)
    if (params.format && params.format !== 'all') qs.set('format', params.format)
    if (params.starred) qs.set('starred', 'true')
    if (params.sort) qs.set('sort', params.sort)
    if (params.page) qs.set('page', String(params.page))
    if (params.page_size) qs.set('page_size', String(params.page_size))
    return request<{
      images: ImageItem[]
      total: number
      page: number
      page_size: number
      has_more: boolean
    }>(`/api/v1/images?${qs.toString()}`)
  },

  uploadImage: (
    file: File,
    opts: { album_id?: string; tags?: string; onProgress?: (pct: number) => void } = {}
  ): Promise<ImageItem> => {
    return new Promise((resolve, reject) => {
      const form = new FormData()
      form.append('file', file, file.name)
      if (opts.album_id) form.append('album_id', opts.album_id)
      if (opts.tags) form.append('tags', opts.tags)

      const xhr = new XMLHttpRequest()
      xhr.open('POST', withBase('/api/v1/images'))
      xhr.withCredentials = true

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && opts.onProgress) {
          opts.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)))
        }
      }

      xhr.onload = () => {
        let data: Record<string, unknown> = {}
        try {
          data = JSON.parse(xhr.responseText || '{}')
        } catch {
          data = { error: normalizeErrorText(xhr.responseText || '', xhr.status) }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          opts.onProgress?.(100)
          const img = (data.image as ImageItem) || ((data.images as ImageItem[])?.[0] as ImageItem)
          resolve(img)
        } else {
          reject(new ApiError((data.error as string) || `Upload failed (${xhr.status})`, xhr.status))
        }
      }

      xhr.onerror = () => reject(new ApiError('Network error during upload', 0))
      xhr.send(form)
    })
  },

  updateImage: (
    id: string,
    patch: { filename?: string; album_id?: string; tags?: string[]; starred?: boolean }
  ) =>
    request<{ image: ImageItem }>(`/api/v1/images/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteImage: (id: string) =>
    request<{ ok: boolean }>(`/api/v1/images/${id}`, { method: 'DELETE' }),

  batchDeleteImages: (ids: string[]) =>
    request<{ deleted: number }>('/api/v1/images/batch/delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  batchMoveImages: (ids: string[], album_id: string) =>
    request<{ ok: boolean }>('/api/v1/images/batch/move', {
      method: 'POST',
      body: JSON.stringify({ ids, album_id }),
    }),

  // Albums
  listAlbums: () => request<{ albums: Album[] }>('/api/v1/albums'),

  createAlbum: (payload: { name: string; description?: string; color?: string }) =>
    request<{ album: Album }>('/api/v1/albums', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAlbum: (id: string, payload: { name: string; description?: string; color?: string }) =>
    request<{ ok: boolean }>(`/api/v1/albums/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAlbum: (id: string) =>
    request<{ ok: boolean }>(`/api/v1/albums/${id}`, { method: 'DELETE' }),

  // Settings
  getSettings: () => request<AppSettings>('/api/v1/settings'),

  updateSettings: (settings: AppSettings) =>
    request<AppSettings>('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  testR2Connection: async (r2: R2Settings): Promise<R2TestResult> => {
    const res = await fetch(withBase('/api/v1/settings/r2/test'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(r2),
    })
    return (await res.json()) as R2TestResult
  },

  // API Tokens
  listTokens: () => request<{ tokens: APIToken[] }>('/api/v1/tokens'),

  createToken: (name: string) =>
    request<{ token: APIToken; raw_token: string }>('/api/v1/tokens', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  deleteToken: (id: string) =>
    request<{ ok: boolean }>(`/api/v1/tokens/${id}`, { method: 'DELETE' }),
}
