/** "Couldn't read", with the last good time. Shows nothing while the source is fine. */
export default function SourceNote({ source, onRetry }) {
  if (source?.status !== 'error') return null
  const when = source.at
    ? new Date(source.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' })
    : null
  return (
    <p className="text-sm text-amber-700">
      Couldn&apos;t read this.{when ? ` Last good read: ${when}.` : ''}
      {onRetry && (
        <button type="button" onClick={onRetry} className="ml-1 min-h-[44px] px-2 font-semibold underline">Try again</button>
      )}
    </p>
  )
}
