import React, { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { passwordStrength } from '../lib/format'
import type { R2Settings, User } from '../types'
import { useI18n } from '../i18n'
import { useTheme } from '../hooks/useTheme'
import { BrandLogo } from '../components/ui/BrandLogo'

interface SetupPageProps {
  onComplete: (user: User, r2Configured: boolean) => void
}

const DEFAULT_R2: R2Settings = {
  account_id: '',
  access_key_id: '',
  secret_access_key: '',
  bucket: '',
  public_url: '',
  endpoint: '',
  path_template: '{yyyy}/{mm}/{shortid}-{filename}.{ext}',
  force_path_style: false,
}

export const SetupPage: React.FC<SetupPageProps> = ({ onComplete }) => {
  const { t, locale, toggleLocale } = useI18n()
  const { theme, toggleTheme } = useTheme()

  const [step, setStep] = useState<1 | 2>(1)
  const [username, setUsername] = useState('admin')
  const [displayName, setDisplayName] = useState('')
  const [siteTitle, setSiteTitle] = useState('R2Drop')
  const [password, setPassword] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [showPw, setShowPw] = useState(false)

  const [r2, setR2] = useState<R2Settings>(DEFAULT_R2)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const strength = passwordStrength(password)

  const validateStep1 = (): boolean => {
    setError('')
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim())) {
      setError(t('usernameHint'))
      return false
    }
    if (password.length < 8) {
      setError(t('passwordHint'))
      return false
    }
    if (password !== confirmPw) {
      setError(t('passwordMismatch'))
      return false
    }
    return true
  }

  const handleNext = (e: React.FormEvent) => {
    e.preventDefault()
    if (validateStep1()) setStep(2)
  }

  const submitSetup = async (includeR2: boolean) => {
    if (!validateStep1()) {
      setStep(1)
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const res = await api.setup({
        username: username.trim(),
        display_name: displayName.trim() || username.trim(),
        password,
        site_title: siteTitle.trim() || 'R2Drop',
        r2: includeR2 ? r2 : undefined,
      })
      onComplete(res.user, res.r2_configured)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Setup failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] bg-dot-grid px-4 py-10 overflow-hidden">
      {/* Ambient radial glow */}
      <div className="pointer-events-none fixed top-[-180px] left-1/2 -translate-x-1/2 h-[420px] w-[680px] rounded-full bg-orange-500/12 blur-[120px]" />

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

      <div className="relative z-10 w-full max-w-xl animate-slide-up">
        <div className="mb-7 flex flex-col items-center text-center">
          <BrandLogo title="R2Drop" />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t('setupTitle')}
          </h1>
          <p className="mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">{t('setupSubtitle')}</p>
        </div>

        {/* Step Indicator */}
        <div className="mb-5 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
              step === 1
                ? 'border-orange-500/60 bg-orange-500/15 text-orange-500'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>1. {t('stepAdmin')}</span>
          </button>
          <div className="h-px w-8 bg-[var(--border-strong)]" />
          <div
            className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
              step === 2
                ? 'border-orange-500/60 bg-orange-500/15 text-orange-500'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
            }`}
          >
            <Cloud className="h-3.5 w-3.5" />
            <span>2. {t('stepR2')}</span>
          </div>
        </div>

        {/* Card */}
        <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
          {error && (
            <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
              {error}
            </div>
          )}

          {step === 1 ? (
            <form onSubmit={handleNext} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('username')} *
                  </label>
                  <div className="relative">
                    <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                    <input
                      autoFocus
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-10 pr-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('siteTitle')}
                  </label>
                  <input
                    value={siteTitle}
                    onChange={(e) => setSiteTitle(e.target.value)}
                    placeholder="R2Drop"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('displayName')}
                </label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Administrator"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('password')} *
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                  <input
                    required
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

                {/* Password strength meter */}
                {password.length > 0 && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex flex-1 gap-1.5">
                      {[1, 2, 3].map((lvl) => (
                        <div
                          key={lvl}
                          className={`h-1.5 flex-1 rounded-full transition-colors ${
                            strength >= lvl
                              ? strength === 1
                                ? 'bg-rose-500'
                                : strength === 2
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              : 'bg-[var(--bg-hover)]'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {strength === 1 ? t('weak') : strength === 2 ? t('medium') : t('strong')}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('confirmPassword')} *
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                  <input
                    required
                    type={showPw ? 'text' : 'password'}
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-10 pr-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-orange-500/25 hover:bg-orange-400 transition-all"
                >
                  <span>{t('nextStep')}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('r2AccountId')}
                  </label>
                  <input
                    value={r2.account_id}
                    onChange={(e) => setR2({ ...r2, account_id: e.target.value })}
                    placeholder="e.g. 9f2c8d..."
                    className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('r2Bucket')}
                  </label>
                  <div className="relative">
                    <HardDrive className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                    <input
                      value={r2.bucket}
                      onChange={(e) => setR2({ ...r2, bucket: e.target.value })}
                      placeholder="my-images"
                      className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-9 pr-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('r2AccessKey')}
                  </label>
                  <input
                    value={r2.access_key_id}
                    onChange={(e) => setR2({ ...r2, access_key_id: e.target.value })}
                    placeholder="R2 Access Key ID"
                    className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {t('r2SecretKey')}
                  </label>
                  <input
                    type="password"
                    value={r2.secret_access_key}
                    onChange={(e) => setR2({ ...r2, secret_access_key: e.target.value })}
                    placeholder="R2 Secret Access Key"
                    className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {t('r2PublicUrl')}
                </label>
                <input
                  value={r2.public_url}
                  onChange={(e) => setR2({ ...r2, public_url: e.target.value })}
                  placeholder="https://img.yourdomain.com"
                  className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-orange-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">{t('r2PublicUrlHint')}</p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStep(1)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>{t('prevStep')}</span>
                </button>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitSetup(false)}
                    className="rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    {t('skipAndFinish')}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitSetup(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/25 hover:bg-orange-400 disabled:opacity-50 transition-all"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{submitting ? '...' : t('finishSetup')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
