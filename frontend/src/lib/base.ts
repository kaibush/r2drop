declare global {
  interface Window {
    __R2DROP_BASE__?: string
  }
}

/**
 * Returns the runtime mount prefix ("" for root, or "/r2" when served under a subpath).
 */
export function getBasePath(): string {
  const injected = typeof window !== 'undefined' ? window.__R2DROP_BASE__ : ''
  if (!injected || injected === '/') return ''
  return injected.replace(/\/+$/, '')
}

/**
 * Prefixes an app-relative API or proxy path with the active subpath base.
 */
export function withBase(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const base = getBasePath()
  if (!base) return path
  if (path === base || path.startsWith(base + '/')) return path
  return base + (path.startsWith('/') ? path : '/' + path)
}
