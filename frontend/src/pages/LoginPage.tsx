import React, { useEffect, useState } from 'react'
import { AlertTriangle, Clock, Eye, EyeOff, Globe, Lock, Moon, Sun, User as UserIcon } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import type { User } from '../types'
import { useI18n } from '../i18n'
import { useTheme } from '../hooks/useTheme'
import { BrandLogo } from '../components/ui/BrandLogo'

interface LoginPageProps {
  siteTitle: string
  onSuccess: (user: User, r2Configured: boolean) => void
}

export const LoginPage: React.FC<LoginPageProps> = ({ siteTitle, onSuccess }) => {
  const { t, locale, toggleLocale } = useI18n()
  const { theme, toggleTheme } = useTheme()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [remaining, setRemaining] = useState<number | null>(null)
  const [retryCountdown, setRetryCountdown] = useState(0)
  const [lockedOut, setLockedOut] = useState(false)

  useEffect(() => {
    if (retryCountdown <= 0) {
      setLockedOut(false)
      return
    }
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [retryCountdown > 0])

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (retryCountdown > 0 || loading) return
    setLoading(true)
    setError('')
    try {
      const res = await api.login(username.trim(), password)
      onSuccess(res.user, res.r2_configured)
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
        if (typeof err.remainingAttempts === 'number') {
          setRemaining(err.remainingAttempts)
        }
        if (err.status === 429 && err.retryAfterSeconds) {
          setRetryCountdown(err.retryAfterSeconds)
          setLockedOut(Boolean(err.lockedOut))
        }
      } else {
        setError('Login failed')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] bg-dot-grid px-4 py-12 overflow-hidden">
      <div className="pointer-events-none fixed top-[-160px] left-1/2 -translate-x-1/2 h-[380px] w-[600px] rounded-full bg-orange-500/12 blur-[120px]" />

      {/* Top right controls */}
      <div className="fixed top-4 right-4 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleLocale}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] backdrop-blur-md hover:text-[var(--text-primary)] transition-colors"
        >
          <Globe className="h-3.5 w-3.5" />
          <span>{locale === 'zh' ? 'EN' : '中文'}</span>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 p-2 text-[var(--text-secondary)] backdrop-blur-md hover:text-[var(--text-primary)] transition-colors"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="relative z-10 w-full max-w-[420px] animate-slide-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLogo title={siteTitle || 'R2Drop'} />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t('loginTitle')}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{t('loginSubtitle')}</p>
        </div>

        <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-7 shadow-2xl backdrop-blur-xl">
          {retryCountdown > 0 ? (
            <div className="mb-5 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm">
              <div className="flex items-center gap-2 font-semibold text-amber-500">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{t('rateLimitTitle')}</span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {lockedOut ? t('lockedOutMsg') : error}
              </p>
              <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 font-mono-num text-xs font-semibold text-amber-400">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {t('retryAfter')}: {formatCountdown(retryCountdown)}
                </span>
              </div>
            </div>
          ) : (
            error && (
              <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
                <p>{error}</p>
                {remaining !== null && remaining > 0 && (
                  <p className="mt-1 font-mono-num text-xs text-rose-300/90">
                    {t('remainingAttempts')}: {remaining}
                  </p>
                )}
              </div>
            )
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t('username')}
              </label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                <input
                  autoFocus
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-10 pr-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t('password')}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                <input
                  required
                  autoComplete="current-password"
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-10 pr-10 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || retryCountdown > 0}
              className="mt-2 inline-flex w-full items-center justify-center rounded-xl bg-orange-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-orange-500/25 hover:bg-orange-400 disabled:opacity-45 transition-all"
            >
              {loading ? t('signingIn') : retryCountdown > 0 ? formatCountdown(retryCountdown) : t('signIn')}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-[var(--text-muted)]">
          R2Drop · {t('brandTagline')}
        </p>
      </div>
    </div>
  )
}
