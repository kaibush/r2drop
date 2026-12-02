import React, { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { api } from './lib/api'
import type { AppSettings, AuthStatus, User } from './types'
import { I18nProvider } from './i18n'
import { ThemeProvider } from './hooks/useTheme'
import { ToastProvider } from './hooks/useToast'
import { SetupPage } from './pages/SetupPage'
import { LoginPage } from './pages/LoginPage'
import { GalleryPage } from './pages/GalleryPage'
import { SettingsPage } from './pages/SettingsPage'

function AppShell() {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'gallery' | 'settings'>('gallery')

  const refreshStatus = useCallback(async () => {
    try {
      const s = await api.getAuthStatus()
      setStatus(s)
      if (s.site_title) {
        document.title = `${s.site_title} — Cloudflare R2 Image Host`
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const handleAuthSuccess = (user: User, r2Configured: boolean) => {
    setStatus((prev) => ({
      initialized: true,
      authenticated: true,
      user,
      r2_configured: r2Configured,
      site_title: prev?.site_title || 'R2Drop',
      max_upload_mb: prev?.max_upload_mb || 25,
      default_copy_format: prev?.default_copy_format || 'url',
      version: prev?.version || '1.0.0',
    }))
    setView('gallery')
  }

  const handleLogout = async () => {
    await api.logout()
    setStatus((prev) => (prev ? { ...prev, authenticated: false, user: undefined } : prev))
    setView('gallery')
  }

  const handleSettingsUpdated = (updated: AppSettings) => {
    setStatus((prev) =>
      prev
        ? {
            ...prev,
            site_title: updated.site_title,
            max_upload_mb: updated.max_upload_mb,
            default_copy_format: updated.default_copy_format,
            r2_configured: Boolean(updated.r2.configured),
          }
        : prev
    )
    if (updated.site_title) {
      document.title = `${updated.site_title} — Cloudflare R2 Image Host`
    }
  }

  if (loading || !status) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <Loader2 className="h-7 w-7 animate-spin text-orange-500" />
      </div>
    )
  }

  if (!status.initialized) {
    return <SetupPage onComplete={handleAuthSuccess} />
  }

  if (!status.authenticated || !status.user) {
    return <LoginPage siteTitle={status.site_title} onSuccess={handleAuthSuccess} />
  }

  if (view === 'settings') {
    return (
      <SettingsPage
        user={status.user}
        onBack={() => setView('gallery')}
        onSettingsUpdated={handleSettingsUpdated}
        onUserUpdated={(u) => setStatus((prev) => (prev ? { ...prev, user: u } : prev))}
      />
    )
  }

  return (
    <GalleryPage
      user={status.user}
      siteTitle={status.site_title}
      r2Configured={status.r2_configured}
      maxUploadMB={status.max_upload_mb}
      defaultCopyFormat={status.default_copy_format}
      onOpenSettings={() => setView('settings')}
      onLogout={handleLogout}
    />
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          <AppShell />
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  )
}
