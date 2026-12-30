import { useState } from 'react'
import { dayLabel, shiftDate } from '../../lib/progressMath'
import AddButton from './AddButton'
import SourceNote from './SourceNote'

const CHANNELS = [['Text', { channel: 'text' }], ['Messenger', { channel: 'messenger' }], ['Call', { channel: 'call' }]]
const BUTTONS = [
  { goal: 'rentals', kind: 'reply', label: 'Renter reply', choices: CHANNELS },
  { goal: 'rentals', kind: 'tour', label: 'Showing' },
  { goal: 'deals', kind: 'seller_conversation', label: 'Seller talk', choices: CHANNELS },
  { goal: 'deals', kind: 'offer', label: 'Offer' },
  { goal: 'jobs', kind: 'application_followup', label: 'Job follow up' },
  { goal: 'sparta', kind: 'work_item', label: 'Sparta item' },
]

/** One tap for work that nothing else records. */
export default function LogRow({ progress }) {
  const { all, today, retry } = progress
  const [yesterday, setYesterday] = useState(false)
  const date = yesterday ? shiftDate(today, -1) : today
  // The names come from Airtable, since this repo is public.
  const people = all.partners?.data?.map((who) => [who, { who }])
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {BUTTONS.map((b) => <AddButton key={b.kind} progress={progress} date={date} {...b} />)}
        {people && <AddButton progress={progress} date={date} goal="ventures" kind="venture_step" label="Venture step" choices={people} />}
      </div>
      <SourceNote source={all.partners} onRetry={retry} />
      <p className="mt-1 text-sm text-slate-500">
        Your taps count for {yesterday ? dayLabel(date) : 'today'}.{' '}
        <button type="button" className="min-h-[44px] font-semibold text-blue-600" onClick={() => setYesterday((y) => !y)}>{yesterday ? 'Log for today' : 'Log for yesterday'}</button>
      </p>
      <p className="text-sm text-slate-500">Showings on your tenant list count by themselves once their time has passed.</p>
    </div>
  )
}
