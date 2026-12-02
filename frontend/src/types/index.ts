export interface User {
  id: string
  username: string
  display_name: string
  role: string
  created_at: string
  updated_at: string
}

export interface AuthStatus {
  initialized: boolean
  authenticated: boolean
  user?: User
  r2_configured: boolean
  site_title: string
  max_upload_mb: number
  default_copy_format: CopyFormat
  version: string
}

export type CopyFormat = 'url' | 'markdown' | 'html' | 'bbcode'
export type ViewMode = 'masonry' | 'grid' | 'list'
export type SortOption = 'newest' | 'oldest' | 'size_desc' | 'size_asc' | 'name'

export interface ImageItem {
  id: string
  key: string
  filename: string
  original_name: string
  mime_type: string
  extension: string
  size: number
  width: number
  height: number
  sha256: string
  album_id: string
  tags: string[]
  starred: boolean
  public_url: string
  proxy_url: string
  download_url: string
  uploaded_by: string
  created_at: string
  updated_at: string
}

export interface Album {
  id: string
  name: string
  description: string
  color: string
  image_count: number
  cover_url?: string
  created_at: string
  updated_at: string
}

export interface R2Settings {
  account_id: string
  access_key_id: string
  secret_access_key?: string
  has_secret_access_key?: boolean
  bucket: string
  public_url: string
  endpoint: string
  path_template: string
  force_path_style: boolean
  configured?: boolean
}

export interface AppSettings {
  site_title: string
  max_upload_mb: number
  default_copy_format: CopyFormat
  r2: R2Settings
}

export interface GalleryStats {
  total_images: number
  total_size: number
  starred_count: number
  month_uploads: number
  album_count: number
  format_counts: Record<string, number>
  r2_configured: boolean
}

export interface APIToken {
  id: string
  name: string
  prefix: string
  last_used_at?: string
  created_at: string
}

export interface R2TestResult {
  ok: boolean
  endpoint: string
  bucket: string
  latency_ms: number
  message: string
}

export interface UploadTask {
  id: string
  file: File
  previewUrl: string
  filename: string
  size: number
  progress: number
  status: 'queued' | 'uploading' | 'done' | 'error'
  error?: string
  result?: ImageItem
}
