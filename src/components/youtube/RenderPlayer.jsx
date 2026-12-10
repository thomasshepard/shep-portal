import { useState } from 'react'
import { Play, ExternalLink } from 'lucide-react'
import { renderSource } from '../../lib/youtube'

/**
 * Plays a finished render inside the portal.
 *
 * The file stays private in Google Drive. Drive's own preview player only plays
 * it for a browser signed in to the Google account that owns the file, so we
 * always show an "Open in Google Drive" button too. On an iPhone the in-page
 * player can be blocked by Safari's cookie rules; the button opens the Drive app.
 *
 * The player loads only after a tap, so opening a video card does not pull a
 * large file over a phone connection.
 */
export default function RenderPlayer({ link, localPath }) {
  const [playing, setPlaying] = useState(false)
  const src = renderSource(link)

  if (!src) {
    return (
      <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-3 text-xs text-gray-600 space-y-1">
        <p className="font-semibold text-gray-700">The video is not on Google Drive yet, so it can't play here.</p>
        {localPath && <p className="break-all">It is on the PC at {localPath}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {playing ? (
        <div className="relative w-full aspect-video rounded-lg overflow-hidden bg-black">
          {src.kind === 'file' ? (
            <video src={src.playUrl} controls autoPlay playsInline className="absolute inset-0 w-full h-full" />
          ) : (
            <iframe
              src={src.playUrl}
              title="Render preview"
              allow="autoplay; fullscreen"
              allowFullScreen
              className="absolute inset-0 w-full h-full border-0"
            />
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          className={`w-full aspect-video rounded-lg bg-gray-900 text-white flex flex-col items-center justify-center gap-2 hover:bg-gray-800 transition-colors`}
        >
          <span className="w-14 h-14 rounded-full bg-white/15 flex items-center justify-center">
            <Play size={28} className="ml-1" />
          </span>
          <span className="text-sm font-semibold">Play the render here</span>
        </button>
      )}
      {src.openUrl && (
        <a
          href={src.openUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold border-2 border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors"
        >
          {src.kind === 'drive' ? 'Open in Google Drive' : 'Open the video'} <ExternalLink size={16} />
        </a>
      )}
      {playing && src.kind === 'drive' && (
        <p className="text-[11px] text-gray-500 text-center">
          If the player asks for access or stays blank, use Open in Google Drive. A new upload can also show "still processing" for a while after it lands.
        </p>
      )}
    </div>
  )
}
