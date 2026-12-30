/** Goals with a step finished today, and the bar. Used by /progress and the Dashboard card. */
export default function ScoreHeader({ progress, compact = false }) {
  const { summary: { score }, all } = progress
  if (!all.steps?.data) return <p className="text-sm text-slate-500">{all.steps?.status === 'error' ? "Couldn't read your next steps" : 'Loading…'}</p>
  if (!score.total) return <p className={`${compact ? 'text-base' : 'text-2xl'} font-semibold text-slate-900`}>Nothing set for today yet</p>
  return (
    <div className="space-y-2.5">
      <p className="flex items-end gap-2.5 text-slate-900">
        <span className={`${compact ? 'text-4xl' : 'text-5xl'} font-bold leading-none tabular-nums`}>{score.done}</span>{' '}
        <span className={`${compact ? 'text-sm' : 'text-lg'} font-semibold leading-tight`}>of {score.total} done today</span>
      </p>
      <div className="grid auto-cols-fr grid-flow-col gap-1" aria-hidden="true">
        {Array.from({ length: score.total }, (_, i) => (
          <span key={i} className={`h-3 rounded ${i < score.done ? 'bg-emerald-600' : 'bg-slate-200'}`} />
        ))}
      </div>
    </div>
  )
}
