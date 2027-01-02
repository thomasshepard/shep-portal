/** Days in a row with a goal moved. Used by /progress and the Dashboard card. */
export default function Streak({ progress }) {
  const { summary: { streak }, movesFailed, movesWaiting } = progress
  if (movesWaiting) return <p className="text-sm text-slate-500">Loading your streak…</p>
  return (
    <p className="text-sm text-slate-500">
      <strong className="text-slate-900">{movesFailed ? 'At least ' : ''}{streak} day{streak === 1 ? '' : 's'} in a row</strong>
      {' '}with at least one goal moved. {movesFailed ? "Some records couldn't be read." : "Sundays don't count against you."}
    </p>
  )
}
