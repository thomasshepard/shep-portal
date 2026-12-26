/** Today's score, its bar and the streak. Used by /progress and the Dashboard card. */
export default function ScoreHeader({ progress, compact = false }) {
  const { summary, all, movesFailed, movesWaiting } = progress
  const { byGoal, score, streak } = summary
  const stepsReady = Boolean(all.steps?.data)
  const stepsFailed = all.steps?.status === 'error' && !stepsReady

  return (
    <div className="space-y-3">
      {stepsReady ? (
        <p className="flex items-end gap-3 text-slate-900">
          <span className={`${compact ? 'text-4xl' : 'text-6xl'} font-bold leading-none tabular-nums`}>{score.done}</span>{' '}
          <span className={`${compact ? 'text-sm' : 'text-lg'} font-semibold leading-tight`}>
            {score.total ? `of ${score.total}` : 'No'} most important next step{score.total === 1 ? '' : 's'} {score.total ? 'done today' : 'set yet'}
          </span>
        </p>
      ) : (
        <p className="text-sm text-slate-500">{stepsFailed ? "Couldn't read your next steps" : 'Loading…'}</p>
      )}
      <div className="grid grid-cols-5 gap-1" aria-hidden="true">
        {byGoal.map((g, i) => (
          <span key={g.goal.key} className={`h-3 rounded ${i < score.done ? 'bg-emerald-600' : 'bg-slate-200'}`} />
        ))}
      </div>
      <p className="text-sm text-slate-500">
        {movesWaiting ? 'Loading your streak…' : (
          <>
            <strong className="text-slate-900">{movesFailed ? 'At least ' : ''}{streak} day{streak === 1 ? '' : 's'} in a row</strong>
            {' '}with at least one goal moved. {movesFailed ? "Some records couldn't be read." : "Sundays don't count against you."}
          </>
        )}
      </p>
    </div>
  )
}
