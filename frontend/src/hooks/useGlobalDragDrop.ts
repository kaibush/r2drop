import { useEffect, useRef, useState } from 'react'

export function useGlobalDragDrop(enabled: boolean, onFiles: (files: File[]) => void) {
  const [isDragging, setIsDragging] = useState(false)
  const depthRef = useRef(0)

  useEffect(() => {
    if (!enabled) {
      setIsDragging(false)
      depthRef.current = 0
      return
    }

    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'))

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depthRef.current += 1
      setIsDragging(true)
    }

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depthRef.current = Math.max(0, depthRef.current - 1)
      if (depthRef.current === 0) {
        setIsDragging(false)
      }
    }

    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depthRef.current = 0
      setIsDragging(false)
      const list = e.dataTransfer?.files
      if (!list || list.length === 0) return
      const images = Array.from(list).filter(
        (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|svg|ico|bmp)$/i.test(f.name)
      )
      if (images.length > 0) {
        onFiles(images)
      }
    }

    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [enabled, onFiles])

  return isDragging
}
