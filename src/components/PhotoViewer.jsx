// Full screen photo viewer: arrows, swipe, arrow keys, Esc to close.
import { useEffect, useRef, useState } from 'react'

export default function PhotoViewer({ photos, start = 0, title = '', onClose }) {
  const [i, setI] = useState(start)
  const touchX = useRef(null)
  const closeRef = useRef(null)
  const n = photos.length
  const step = (d) => setI((p) => (p + d + n) % n)

  useEffect(() => {
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => { document.body.style.overflow = before }
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') setI((p) => (p - 1 + n) % n)
      if (e.key === 'ArrowRight') setI((p) => (p + 1) % n)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [n, onClose])

  const btn = 'absolute min-w-[48px] min-h-[48px] rounded-full bg-white/15 text-white text-2xl font-bold'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photos of ${title}`}
      className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center"
      onClick={onClose}
      onTouchStart={(e) => { touchX.current = e.touches.length === 1 ? e.touches[0].clientX : null }}
      onTouchEnd={(e) => {
        if (touchX.current == null || n < 2) return
        const dx = e.changedTouches[0].clientX - touchX.current
        if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1)
      }}
    >
      <img src={photos[i].full} alt={`${title}, photo ${i + 1} of ${n}`} className="max-w-full max-h-full object-contain" onClick={(e) => e.stopPropagation()} />
      <button ref={closeRef} type="button" aria-label="Close" onClick={onClose} className={`${btn} top-3 right-3`}>×</button>
      {n > 1 && (
        <>
          <button type="button" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); step(-1) }} className={`${btn} left-2 top-1/2 -translate-y-1/2`}>‹</button>
          <button type="button" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); step(1) }} className={`${btn} right-2 top-1/2 -translate-y-1/2`}>›</button>
          <p className="absolute bottom-4 inset-x-0 text-center text-white text-sm">{i + 1} of {n}</p>
        </>
      )}
    </div>
  )
}
