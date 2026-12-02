import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Shield,
  Sliders,
  Terminal,
  Trash2,
  Wifi,
  XCircle,
} from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { withBase } from '../lib/base'
import { copyText, formatDate } from '../lib/format'
import type { APIToken, AppSettings, CopyFormat, R2TestResult, User } from '../types'
import { useI18n } from '../i18n'
import { useToast } from '../hooks/useToast'

interface SettingsPageProps {
  user: User
  onBack: () => void
  onSettingsUpdated: (settings: AppSettings) => void
  onUserUpdated: (user: User) => void
}

type TabKey = 'r2' | 'general' | 'tokens' | 'security'

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  onBack,
  onSettingsUpdated,
  onUserUpdated,
}) => {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const [tab, setTab] = useState<TabKey>('r2')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<R2TestResult | null>(null)

  const [settings, setSettings] = useState<AppSettings>({
    site_title: 'R2Drop',
    max_upload_mb: 25,
    default_copy_format: 'url',
    r2: {
      account_id: '',
      access_key_id: '',
      secret_access_key: '',
      bucket: '',
      public_url: '',
      endpoint: '',
      path_template: '{yyyy}/{mm}/{shortid}-{filename}.{ext}',
      force_path_style: false,
    },
  })

  // API Tokens
  const [tokens, setTokens] = useState<APIToken[]>([])
  const [newTokenName, setNewTokenName] = useState('')
  const [createdRawToken, setCreatedRawToken] = useState('')
  const [copiedToken, setCopiedToken] = useState(false)

  // Security / Profile
  const [displayName, setDisplayName] = useState(user.display_name)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const [s, tk] = await Promise.all([api.getSettings(), api.listTokens()])
        setSettings({
          ...s,
          r2: { ...s.r2, secret_access_key: '' },
        })
        setTokens(tk.tokens)
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to load settings', 'error')
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [])

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const updated = await api.updateSettings(settings)
      setSettings({ ...updated, r2: { ...updated.r2, secret_access_key: '' } })
      onSettingsUpdated(updated)
      toast(t('saved'))
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to save', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleTestR2 = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await api.testR2Connection(settings.r2)
      setTestResult(res)
    } catch (err) {
      setTestResult({
        ok: false,
        endpoint: settings.r2.endpoint,
        bucket: settings.r2.bucket,
        latency_ms: 0,
        message: err instanceof Error ? err.message : 'Connection failed',
      })
    } finally {
      setTesting(false)
    }
  }

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTokenName.trim()) return
    try {
      const res = await api.createToken(newTokenName.trim())
      setTokens((prev) => [res.token, ...prev])
      setCreatedRawToken(res.raw_token)
      setNewTokenName('')
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to create token', 'error')
    }
  }

  const handleDeleteToken = async (id: string) => {
    try {
      await api.deleteToken(id)
      setTokens((prev) => prev.filter((x) => x.id !== id))
      toast(t('saved'))
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to revoke token', 'error')
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await api.updateProfile(displayName.trim())
      onUserUpdated(res.user)
      toast(t('saved'))
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to update profile', 'error')
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword !== confirmNewPassword) {
      toast(t('passwordMismatch'), 'error')
      return
    }
    try {
      await api.changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmNewPassword('')
      toast(t('saved'))
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to change password', 'error')
    }
  }

  const tabs: { id: TabKey; label: string; icon: React.ReactNode }[] = [
    { id: 'r2', label: t('tabR2'), icon: <Cloud className="h-4 w-4" /> },
    { id: 'general', label: t('tabGeneral'), icon: <Sliders className="h-4 w-4" /> },
    { id: 'tokens', label: t('tabTokens'), icon: <KeyRound className="h-4 w-4" /> },
    { id: 'security', label: t('tabSecurity'), icon: <Shield className="h-4 w-4" /> },
  ]

  const curlSnippet = `curl -X POST ${window.location.origin}${withBase('/api/v1/images')} \\\n  -H "X-API-Key: ${createdRawToken || 'r2d_your_api_token'}" \\\n  -F "file=@./screenshot.png"`

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{t('allImages')}</span>
            </button>
            <h1 className="text-lg font-semibold tracking-tight">{t('settings')}</h1>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
              settings.r2.configured
                ? 'bg-emerald-500/12 text-emerald-500'
                : 'bg-amber-500/12 text-amber-500'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                settings.r2.configured ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {settings.r2.configured ? t('r2Connected') : t('r2NotConfigured')}
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8">
        <div className="flex flex-col md:flex-row gap-6">
          {/* Side Tabs */}
          <nav className="flex md:w-56 shrink-0 flex-row md:flex-col gap-1 overflow-x-auto no-scrollbar pb-1 md:pb-0">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  tab === item.id
                    ? 'bg-orange-500/14 text-orange-500'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          {/* Content Panel */}
          <main className="flex-1 min-w-0">
            {loading ? (
              <div className="flex h-64 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
              </div>
            ) : (
              <>
                {/* Tab 1: Cloudflare R2 */}
                {tab === 'r2' && (
                  <form
                    onSubmit={handleSaveSettings}
                    className="space-y-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                          {t('r2AccountId')}
                        </label>
                        <input
                          value={settings.r2.account_id}
                          onChange={(e) =>
                            setSettings({ ...settings, r2: { ...settings.r2, account_id: e.target.value } })
                          }
                          placeholder="Cloudflare 32-char Account ID"
                          className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                          {t('r2Bucket')} *
                        </label>
                        <input
                          required
                          value={settings.r2.bucket}
                          onChange={(e) =>
                            setSettings({ ...settings, r2: { ...settings.r2, bucket: e.target.value } })
                          }
                          placeholder="my-r2-images"
                          className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                          {t('r2AccessKey')} *
                        </label>
                        <input
                          required
                          value={settings.r2.access_key_id}
                          onChange={(e) =>
                            setSettings({ ...settings, r2: { ...settings.r2, access_key_id: e.target.value } })
                          }
                          className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                          {t('r2SecretKey')} {settings.r2.has_secret_access_key ? '' : '*'}
                        </label>
                        <input
                          type="password"
                          required={!settings.r2.has_secret_access_key}
                          value={settings.r2.secret_access_key || ''}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              r2: { ...settings.r2, secret_access_key: e.target.value },
                            })
                          }
                          placeholder={
                            settings.r2.has_secret_access_key ? t('r2SecretPlaceholderSaved') : '••••••••••••'
                          }
                          className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        {t('r2PublicUrl')}
                      </label>
                      <input
                        value={settings.r2.public_url}
                        onChange={(e) =>
                          setSettings({ ...settings, r2: { ...settings.r2, public_url: e.target.value } })
                        }
                        placeholder="https://img.yourdomain.com"
                        className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                      />
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{t('r2PublicUrlHint')}</p>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        {t('r2PathTemplate')}
                      </label>
                      <input
                        value={settings.r2.path_template}
                        onChange={(e) =>
                          setSettings({ ...settings, r2: { ...settings.r2, path_template: e.target.value } })
                        }
                        className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                      />
                      <p className="mt-1 font-mono-num text-[11px] text-[var(--text-muted)]">
                        {t('r2PathHint')}
                      </p>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        {t('r2Endpoint')}
                      </label>
                      <input
                        value={settings.r2.endpoint}
                        onChange={(e) =>
                          setSettings({ ...settings, r2: { ...settings.r2, endpoint: e.target.value } })
                        }
                        placeholder="https://<account_id>.r2.cloudflarestorage.com"
                        className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                      />
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{t('r2EndpointHint')}</p>
                    </div>

                    <label className="flex items-center gap-2.5 cursor-pointer text-xs text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={settings.r2.force_path_style}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            r2: { ...settings.r2, force_path_style: e.target.checked },
                          })
                        }
                        className="h-4 w-4 accent-orange-500 rounded"
                      />
                      <span>{t('r2ForcePathStyle')}</span>
                    </label>

                    {testResult && (
                      <div
                        className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                          testResult.ok
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                            : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                        }`}
                      >
                        {testResult.ok ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <p className="font-medium">{testResult.message}</p>
                          <p className="mt-0.5 font-mono-num opacity-80">
                            {testResult.endpoint} · {testResult.bucket} · {testResult.latency_ms}ms
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        disabled={testing}
                        onClick={handleTestR2}
                        className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                      >
                        {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
                        <span>{testing ? t('testing') : t('testConnection')}</span>
                      </button>

                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 hover:bg-orange-400 disabled:opacity-50"
                      >
                        <Save className="h-4 w-4" />
                        <span>{saving ? t('saving') : t('saveSettings')}</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Tab 2: General & Upload */}
                {tab === 'general' && (
                  <form
                    onSubmit={handleSaveSettings}
                    className="space-y-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
                  >
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        {t('siteTitle')}
                      </label>
                      <input
                        value={settings.site_title}
                        onChange={(e) => setSettings({ ...settings, site_title: e.target.value })}
                        className="w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        {t('maxUploadSize')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={settings.max_upload_mb}
                        onChange={(e) =>
                          setSettings({ ...settings, max_upload_mb: Math.max(1, Number(e.target.value) || 25) })
                        }
                        className="font-mono-num w-36 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">
                        {t('defaultCopyFmt')}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {(['url', 'markdown', 'html', 'bbcode'] as CopyFormat[]).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => setSettings({ ...settings, default_copy_format: fmt })}
                            className={`rounded-xl border px-4 py-2 text-xs font-semibold uppercase transition-all ${
                              settings.default_copy_format === fmt
                                ? 'border-orange-500 bg-orange-500/15 text-orange-500'
                                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {fmt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-end">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 hover:bg-orange-400 disabled:opacity-50"
                      >
                        <Save className="h-4 w-4" />
                        <span>{saving ? t('saving') : t('saveSettings')}</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Tab 3: API Tokens */}
                {tab === 'tokens' && (
                  <div className="space-y-5">
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
                      <form onSubmit={handleCreateToken} className="flex flex-col sm:flex-row gap-2.5">
                        <input
                          value={newTokenName}
                          onChange={(e) => setNewTokenName(e.target.value)}
                          placeholder={t('tokenNamePlaceholder')}
                          className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!newTokenName.trim()}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-400 disabled:opacity-45"
                        >
                          <Plus className="h-4 w-4" />
                          <span>{t('createToken')}</span>
                        </button>
                      </form>

                      {createdRawToken && (
                        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
                          <p className="text-xs font-medium text-amber-400 mb-2">{t('tokenCreatedWarn')}</p>
                          <div className="flex items-center gap-2">
                            <code className="font-mono-num flex-1 break-all rounded-lg bg-black/35 px-3 py-2 text-xs text-white">
                              {createdRawToken}
                            </code>
                            <button
                              type="button"
                              onClick={async () => {
                                if (await copyText(createdRawToken)) {
                                  setCopiedToken(true)
                                  toast(t('copySuccess'))
                                  window.setTimeout(() => setCopiedToken(false), 1800)
                                }
                              }}
                              className="rounded-lg bg-orange-500 p-2 text-white hover:bg-orange-400"
                            >
                              {copiedToken ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {tokens.length === 0 ? (
                        <p className="py-6 text-center text-sm text-[var(--text-muted)]">{t('noTokens')}</p>
                      ) : (
                        <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                          {tokens.map((tk) => (
                            <div key={tk.id} className="flex items-center justify-between gap-4 px-4 py-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-medium text-sm text-[var(--text-primary)]">{tk.name}</span>
                                  <code className="font-mono-num rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                                    {tk.prefix}...
                                  </code>
                                </div>
                                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                  {t('lastUsed')}: {tk.last_used_at ? formatDate(tk.last_used_at, locale) : t('neverUsed')}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteToken(tk.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 px-2.5 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500 hover:text-white transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>{t('revoke')}</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* cURL / PicGo Example */}
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
                      <div className="mb-3 flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <Terminal className="h-4 w-4 text-orange-500" />
                          <span>{t('apiExampleTitle')}</span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyText(curlSnippet)) toast(t('copySuccess'))
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </button>
                      </div>
                      <pre className="font-mono-num overflow-x-auto rounded-xl bg-black/80 p-4 text-xs leading-relaxed text-zinc-200">
                        {curlSnippet}
                      </pre>
                    </div>
                  </div>
                )}

                {/* Tab 4: Security & Profile */}
                {tab === 'security' && (
                  <div className="space-y-5">
                    <form
                      onSubmit={handleSaveProfile}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4"
                    >
                      <h2 className="text-sm font-semibold">{t('profileSection')}</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                            {t('username')}
                          </label>
                          <input
                            disabled
                            value={user.username}
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3.5 py-2.5 text-sm text-[var(--text-muted)]"
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                            {t('displayName')}
                          </label>
                          <input
                            required
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-400"
                        >
                          {t('saveChanges')}
                        </button>
                      </div>
                    </form>

                    <form
                      onSubmit={handleChangePassword}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4"
                    >
                      <h2 className="text-sm font-semibold">{t('updatePassword')}</h2>
                      <div className="space-y-3 max-w-md">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                            {t('currentPassword')}
                          </label>
                          <input
                            required
                            type="password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                            {t('newPassword')}
                          </label>
                          <input
                            required
                            minLength={8}
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                            {t('confirmPassword')}
                          </label>
                          <input
                            required
                            minLength={8}
                            type="password"
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-400"
                        >
                          {t('updatePassword')}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
