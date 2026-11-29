import { useState } from 'react'
import { CheckCircle2, Loader2, X, RotateCcw } from 'lucide-react'
import { packageWrite } from '../../lib/youtube'

export default function PackagingCard({ video, busy, onWriteVideo }) {
  const [mixTitle, setMixTitle] = useState(video.packages?.pick || 1)
  const [mixThumb, setMixThumb] = useState(video.packages?.pick || 1)
  const [redoNote, setRedoNote] = useState('')

  if (!video.packages) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
        <p className="text-sm text-gray-500">The PC makes three packages after the render.</p>
      </div>
    )
  }

  const isPicked = (n) => video.packages.pick === n
  const isChosen = (n) => {
    if (!video.packageChoice) return false
    if (video.packageChoice.action === 'use') return video.packageChoice.n === n
    if (video.packageChoice.action === 'mix') return video.packageChoice.title === n || video.packageChoice.thumb === n
    return false
  }

  const handleWrite = async (fields, message) => {
    await onWriteVideo(fields, message)
  }

  const choosePackage = (n) => {
    const fields = packageWrite(video, { action: 'use', n })
    if (fields) handleWrite(fields, `Package ${n} chosen. The PC copies the thumbnail.`)
  }

  const chooseMix = () => {
    const fields = packageWrite(video, { action: 'mix', title: mixTitle, thumb: mixThumb })
    if (fields) handleWrite(fields, `Mixed: title from ${mixTitle}, thumbnail from ${mixThumb}. The PC copies the thumbnail.`)
  }

  const askRedo = () => {
    const fields = packageWrite(video, { action: 'redo', note: redoNote })
    if (fields) handleWrite(fields, 'The PC makes three new packages from your note.')
  }

  return (
    <div className="rounded-xl border border-gray-200 p-4 space-y-4">
      <h3 className="text-base font-bold text-gray-900">Pick the packaging</h3>

      {video.hook && (
        <div className="rounded-lg bg-gray-100 px-3 py-2">
          <span className="text-xs font-semibold text-gray-500">Hook</span>
          <p className="text-sm text-gray-900 mt-0.5 break-words">{video.hook}</p>
        </div>
      )}

      <div className="space-y-4">
        {video.packages.packages.map((pkg) => (
          <div key={pkg.n} className="space-y-2">
            <div className="relative">
              {pkg.thumbUrl ? (
                <img
                  src={pkg.thumbUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full aspect-video object-cover rounded-lg"
                />
              ) : (
                <div className="w-full aspect-video rounded-lg bg-gray-100 flex items-center justify-center text-sm text-gray-500">
                  No image
                </div>
              )}
            </div>
            <div className="space-y-1">
              <p className="font-bold text-gray-900">{pkg.title}</p>
              {pkg.score && (
                <p className="text-xs text-gray-500">{pkg.score.total}/30</p>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                {isPicked(pkg.n) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                    <CheckCircle2 size={10} /> Pick
                  </span>
                )}
                {video.packages.pickWhy && isPicked(pkg.n) && (
                  <span className="text-xs text-gray-600">{video.packages.pickWhy}</span>
                )}
                {isChosen(pkg.n) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                    Chosen
                  </span>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => choosePackage(pkg.n)}
                disabled={busy}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {busy ? <Loader2 size={14} className="mx-auto animate-spin" /> : 'Use this'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-gray-200 p-3 space-y-3">
        <span className="text-xs font-semibold text-gray-500">Mix</span>
        <div className="flex gap-2">
          <select
            value={mixTitle}
            onChange={e => setMixTitle(Number(e.target.value))}
            disabled={busy}
            className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm"
          >
            {video.packages.packages.map(p => (
              <option key={p.n} value={p.n}>Title {p.n}: {p.title.slice(0, 30)}{p.title.length > 30 ? '…' : ''}</option>
            ))}
          </select>
          <select
            value={mixThumb}
            onChange={e => setMixThumb(Number(e.target.value))}
            disabled={busy}
            className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm"
          >
            {video.packages.packages.map(p => (
              <option key={p.n} value={p.n}>Thumb {p.n}: {p.thumbText.slice(0, 20)}{p.thumbText.length > 20 ? '…' : ''}</option>
            ))}
          </select>
        </div>
        <button
          onClick={chooseMix}
          disabled={busy}
          className="w-full min-h-[44px] px-3 py-2 rounded-lg text-sm font-semibold border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          {busy ? <Loader2 size={14} className="mx-auto animate-spin" /> : 'Use mix'}
        </button>
      </div>

      <div className="rounded-lg border border-gray-200 p-3 space-y-3">
        <span className="text-xs font-semibold text-gray-500">Redo</span>
        <textarea
          value={redoNote}
          onChange={e => setRedoNote(e.target.value)}
          placeholder="What to change..."
          rows={2}
          disabled={busy}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm resize-y"
        />
        <button
          onClick={askRedo}
          disabled={busy || !redoNote.trim()}
          className="w-full min-h-[44px] px-3 py-2 rounded-lg text-sm font-semibold border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50 transition-colors"
        >
          {busy ? <Loader2 size={14} className="mx-auto animate-spin" /> : 'Redo packages'}
        </button>
      </div>
    </div>
  )
}