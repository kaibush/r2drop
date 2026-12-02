import React from 'react'
import { CloudUpload } from 'lucide-react'
import { useI18n } from '../../i18n'

interface DropOverlayProps {
  visible: boolean
}

export const DropOverlay: React.FC<DropOverlayProps> = ({ visible }) => {
  const { t } = useI18n()
  if (!visible) return null

  return (
    <div className="pointer-events-none fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/35 dark:bg-black/70 backdrop-blur-md p-6 animate-fade-in">
      <div className="flex max-w-lg w-full flex-col items-center justify-center rounded-3xl border-2 border-dashed border-orange-500/80 bg-[var(--bg-surface)]/90 px-8 py-14 text-center shadow-2xl">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-500 animate-pulse-ring">
          <CloudUpload className="h-8 w-8" />
        </div>
        <h3 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          {t('dropOverlayTitle')}
        </h3>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">{t('dropOverlaySub')}</p>
      </div>
    </div>
  )
}
