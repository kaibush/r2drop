import React from 'react'

interface BrandLogoProps {
  title?: string
  compact?: boolean
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ title = 'R2Drop', compact = false }) => {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 shadow-lg shadow-orange-500/20 ring-1 ring-white/15">
        <svg viewBox="0 0 36 36" className="h-5 w-5" fill="none">
          <path
            d="M8 23.5C8 19.6 11 16.5 14.8 16.2C16.1 12 20 9 24.6 9C24.9 9 25.3 9 25.6 9.1C22.4 10.6 20.3 13.8 20.3 17.4C20.3 17.7 20.3 17.9 20.4 18.1H25.2C27.6 18.1 29.5 20.1 29.5 22.5C29.5 24.9 27.6 26.8 25.2 26.8H11.7C9.6 26.8 8 25.3 8 23.5Z"
            fill="white"
          />
          <circle cx="12.5" cy="12.5" r="2.6" fill="#FFEDD5" />
        </svg>
      </div>
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </span>
          <span className="mt-0.5 text-[10px] font-medium uppercase tracking-widest text-orange-500/90">
            R2 Gallery
          </span>
        </div>
      )}
    </div>
  )
}
