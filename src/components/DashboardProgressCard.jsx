import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProgress } from '../hooks/useProgress'
import { CARD_SOURCES } from '../lib/progress'
import { GOALS, weekLine } from '../lib/progressMath'
import NextSteps from './progress/NextSteps'
import ScoreHeader from './progress/ScoreHeader'
import SourceNote from './progress/SourceNote'

const WAIT_MS = 5000

/**
 * Today's progress at the top of the Dashboard, admins only (the Dashboard decides).
 * It starts reading once the Dashboard's own content is in, or after a few seconds if
 * something there is slow. No rent, cash or results here; those stay on /progress.
 */
export default function DashboardProgressCard({ ready }) {
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  const progress = useProgress(CARD_SOURCES, ready || waited)
  const { all, summary, today, failed, retry, movesWaiting } = progress

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-800">Progress</h2>
        <Link to="/progress" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-blue-600">Open progress page</Link>
      </div>
      <ScoreHeader progress={progress} compact />
      <SourceNote source={all.steps} onRetry={retry} />
      {all.steps?.data && (summary.score.total
        ? <NextSteps progress={progress} compact />
        : <p className="text-sm text-slate-500">Name one next step for each goal on the progress page.</p>)}
      {!movesWaiting && (
        <div className="border-t border-slate-100 pt-3">
          <p className="mb-1 text-sm font-semibold text-slate-900">This week&apos;s daily work</p>
          <ul className="space-y-1 text-sm text-slate-500">
            {GOALS.map((g) => (
              <li key={g.key} className="break-words"><span className="font-medium text-slate-900">{g.label}:</span> {weekLine(summary.counts, g.key, today, failed)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
