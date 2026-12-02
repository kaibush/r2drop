import React, { useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  Loader2,
  X,
} from 'lucide-react'
import type { CopyFormat, UploadTask } from '../../types'
import { copyText, formatBytes, formatLink } from '../../lib/format'
import { FILE_KIND_STYLES, getFileKind } from '../../lib/fileType'
import { useI18n } from '../../i18n'
import { useToast } from '../../hooks/useToast'
import { FileKindIcon } from '../ui/FileKindIcon'

interface UploadTrayProps {
  tasks: UploadTask[]
  defaultCopyFormat: CopyFormat
  onClearFinished: () => void
  onDismissTask: (id: string) => void
  onPreviewResult?: (task: UploadTask) => void
}

export const UploadTray: React.FC<UploadTrayProps> = ({
  tasks,
  defaultCopyFormat,
  onClearFinished,
  onDismissTask,
  onPreviewResult,
}) => {
  const { t } = useI18n()
  const { toast } = useToast()
  const [collapsed, setCollapsed] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  if (tasks.length === 0) return null

  const activeCount = tasks.filter((x) => x.status === 'queued' || x.status === 'uploading').length
  const doneCount = tasks.filter((x) => x.status === 'done').length

  const handleCopy = async (task: UploadTask, fmt: CopyFormat) => {
    if (!task.result) return
    const text = formatLink(task.result, fmt)
    const ok = await copyText(text)
    if (ok) {
      setCopiedId(`${task.id}-${fmt}`)
      toast(t('copySuccess'))
      window.setTimeout(() => setCopiedId(null), 1600)
    }
  }

  return (
    <div className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:bottom-4 sm:right-4 z-[65] sm:w-96 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 backdrop-blur-xl shadow-2xl animate-slide-up">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          {activeCount > 0 ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          )}
          <span>
            {t('uploadQueue')} ({doneCount}/{tasks.length})
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {doneCount > 0 && (
            <button
              type="button"
              onClick={onClearFinished}
              className="rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              {t('clearDone')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {tasks.map((task) => {
            const ext = task.filename.includes('.') ? task.filename.split('.').pop() || '' : ''
            const kind = getFileKind(task.result?.mime_type || task.file.type, task.result?.extension || ext)
            const style = FILE_KIND_STYLES[kind]

            return (
              <div key={task.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <button
                  type="button"
                  disabled={!task.result}
                  onClick={() => task.result && onPreviewResult?.(task)}
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                >
                  {task.previewUrl ? (
                    <img
                      src={task.previewUrl}
                      alt={task.filename}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className={`flex h-full w-full items-center justify-center ${style.badgeBg} ${style.badgeText}`}>
                      <FileKindIcon kind={kind} className="h-5 w-5" />
                    </div>
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {task.filename}
                    </p>
                    <span className="font-mono-num shrink-0 text-[10px] text-[var(--text-muted)]">
                      {formatBytes(task.size)}
                    </span>
                  </div>

                  {task.status === 'uploading' || task.status === 'queued' ? (
                    <div className="mt-1.5">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all duration-150"
                          style={{ width: `${Math.max(8, task.progress)}%` }}
                        />
                      </div>
                    </div>
                  ) : task.status === 'error' ? (
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-rose-500">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span className="truncate">{task.error || t('uploadFailed')}</span>
                    </div>
                  ) : (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopy(task, defaultCopyFormat)}
                        className="inline-flex items-center gap-1 rounded-md bg-orange-500/12 px-2 py-0.5 text-[11px] font-medium text-orange-500 hover:bg-orange-500/20 transition-colors"
                      >
                        {copiedId === `${task.id}-${defaultCopyFormat}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{defaultCopyFormat.toUpperCase()}</span>
                      </button>
                      {defaultCopyFormat !== 'markdown' && (
                        <button
                          type="button"
                          onClick={() => handleCopy(task, 'markdown')}
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          {copiedId === `${task.id}-markdown` ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <FileCode2 className="h-3 w-3" />
                          )}
                          <span>MD</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {(task.status === 'done' || task.status === 'error') && (
                  <button
                    type="button"
                    onClick={() => onDismissTask(task.id)}
                    className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
