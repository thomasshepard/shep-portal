import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProgress } from '../hooks/useProgress'
import { CARD_SOURCES } from '../lib/progress'
import NextSteps from './progress/NextSteps'
import ScoreHeader from './progress/ScoreHeader'
import SourceNote from './progress/SourceNote'
import Streak from './progress/Streak'

const WAIT_MS = 5000

/**
 * Today's progress at the top of the Dashboard, admins only (the Dashboard decides). It
 * shares its store and its rules with /progress, so the first step and the score match.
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
  const { all, retry } = progress

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-800">Progress</h2>
        <Link to="/progress" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-blue-600">Open progress page</Link>
      </div>
      <ScoreHeader progress={progress} compact />
      <SourceNote source={all.steps} onRetry={retry} />
      {all.steps?.data && <NextSteps progress={progress} compact />}
      <div className="mt-4 border-t border-slate-100 pt-3"><Streak progress={progress} /></div>
    </div>
  )
}
