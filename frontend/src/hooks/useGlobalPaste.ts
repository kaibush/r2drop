import { useEffect } from 'react'
import { makePastedFilename } from '../lib/format'

/**
 * Listens globally for Ctrl+V / Cmd+V clipboard paste events containing files (images, HTML, PDF, etc.).
 * Allows normal text pasting inside inputs/textareas, while capturing file payloads anywhere.
 */
export function useGlobalPaste(enabled: boolean, onFiles: (files: File[]) => void) {
  useEffect(() => {
    if (!enabled) return

    const handlePaste = (e: ClipboardEvent) => {
      const dt = e.clipboardData
      if (!dt) return

      const extracted: File[] = []

      // 1. Check clipboardData.items (covers screenshots, copied images, and copied files)
      if (dt.items && dt.items.length > 0) {
        for (let i = 0; i < dt.items.length; i++) {
          const item = dt.items[i]
          if (item.kind === 'file') {
            const raw = item.getAsFile()
            if (raw) {
              const name =
                raw.name && raw.name !== 'image.png' && raw.name !== 'blob'
                  ? raw.name
                  : makePastedFilename(raw.type || 'image/png')
              extracted.push(new File([raw], name, { type: raw.type, lastModified: Date.now() }))
            }
          }
        }
      }

      // 2. Fallback to clipboardData.files
      if (extracted.length === 0 && dt.files && dt.files.length > 0) {
        for (let i = 0; i < dt.files.length; i++) {
          const f = dt.files[i]
          const name = f.name && f.name !== 'image.png' ? f.name : makePastedFilename(f.type || 'application/octet-stream')
          extracted.push(new File([f], name, { type: f.type || 'application/octet-stream', lastModified: Date.now() }))
        }
      }

      if (extracted.length > 0) {
        e.preventDefault()
        onFiles(extracted)
      }
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [enabled, onFiles])
}
