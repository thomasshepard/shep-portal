import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Briefcase, ExternalLink, FileText } from 'lucide-react'
import {
  FIELDS, SKIP_REASONS, LIVE_BADGE,
  fetchJobLists, updateJobPosting, previousValues, centralToday, timeAgo,
} from '../lib/jobSearch'

const TABS = [
  { key: 'needsReview', label: 'Needs review', empty: 'Nothing needs review' },
  { key: 'letterReady', label: 'Letter ready', empty: 'No letters ready' },
  { key: 'applied',     label: 'Applied',      empty: 'No applications in the last 30 days' },
]

const EMPTY = { needsReview: [], letterReady: [], applied: [] }
const UNDO_MS = 6000

const str = (v) => (v == null ? '' : String(v))

function withFields(record, fields) {
  return { ...record, fields: { ...record.fields, ...fields } }
}

// Each action: which list the card leaves, where it lands, and the fields written.
function planFor(kind, record, extra) {
  if (kind === 'approve') {
    return { label: 'Approved', fields: { [FIELDS.STAGE]: 'Approved' }, from: 'needsReview', to: 'needsReview' }
  }
  if (kind === 'skip') {
    return {
      label: `Skipped: ${extra.reason}`,
      fields: { [FIELDS.STAGE]: 'Skipped', [FIELDS.SKIP_REASON]: extra.reason, [FIELDS.STATUS]: 'Not Relevant' },
      from: extra.tab, to: null,
    }
  }
  return {
    label: 'Marked applied',
    fields: { [FIELDS.STAGE]: 'Applied', [FIELDS.APPLIED_ON]: centralToday(), [FIELDS.STATUS]: 'Applied' },
    from: 'letterReady', to: 'applied',
  }
}

function JobCard({ record, tab, busy, onApprove, onSkip, onApplied }) {
  const f = record.fields
  const stage = str(f[FIELDS.STAGE])
  const live = str(f[FIELDS.LIVE_CHECK])
  const checked = timeAgo(f[FIELDS.LIVE_CHECKED_ON])
  const posting = str(f[FIELDS.EMPLOYER_LINK]) || str(f[FIELDS.JOB_LINK])
  const pdf = str(f[FIELDS.COVER_LETTER_PDF])
  const letterComing = tab === 'needsReview' && stage === 'Approved'

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-slate-900 leading-snug">{str(f[FIELDS.TITLE]) || 'Untitled'}</h3>
          <p className="text-sm text-slate-500">{str(f[FIELDS.COMPANY])}</p>
        </div>
        {letterComing && (
          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 flex-shrink-0">Letter coming</span>
        )}
      </div>

      {f[FIELDS.PAY] && <p className="text-sm font-medium text-slate-700">{str(f[FIELDS.PAY])}</p>}
      {f[FIELDS.FIT_SUMMARY] && <p className="text-sm text-slate-600 whitespace-pre-line">{str(f[FIELDS.FIT_SUMMARY])}</p>}

      <div className="flex flex-wrap items-center gap-3">
        {live && (
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${LIVE_BADGE[live] || 'bg-slate-100 text-slate-600'}`}>
            {live}{checked ? `, checked ${checked}` : ''}
          </span>
        )}
        {posting && (
          <a href={posting} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1">
            Open posting <ExternalLink size={12} />
          </a>
        )}
        {tab === 'letterReady' && pdf && (
          <a href={pdf} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1">
            <FileText size={13} /> Open PDF
          </a>
        )}
      </div>

      {tab !== 'applied' && !letterComing && (
        <div className="flex gap-2 pt-2 border-t border-slate-100">
          {tab === 'needsReview' && (
            <button disabled={busy} onClick={() => onApprove(record)} className="flex-1 bg-green-600 text-white text-sm font-medium px-3 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50">
              Approve
            </button>
          )}
          {tab === 'letterReady' && (
            <button disabled={busy} onClick={() => onApplied(record)} className="flex-1 bg-blue-600 text-white text-sm font-medium px-3 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50">
              Mark Applied
            </button>
          )}
          <button disabled={busy} onClick={() => onSkip(record)} className="flex-1 border border-slate-300 text-slate-700 text-sm font-medium px-3 py-2 rounded-lg hover:bg-slate-50 disabled:opacity-50">
            Skip
          </button>
        </div>
      )}
    </div>
  )
}

function SkipPicker({ record, onCancel, onPick }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end md:justify-center md:items-center md:p-4" onClick={onCancel}>
      <div className="absolute inset-0 bg-black/30" />
      <div className="relative bg-white w-full rounded-t-2xl px-5 pt-4 pb-8 md:rounded-2xl md:max-w-sm md:pb-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-base font-semibold text-slate-900">Skip reason</h2>
        <p className="text-sm text-slate-500 mb-3 truncate">{str(record.fields[FIELDS.TITLE])}</p>
        <div className="grid grid-cols-1 gap-1.5 max-h-[60vh] overflow-y-auto">
          {SKIP_REASONS.map(r => (
            <button key={r} onClick={() => onPick(r)} className="text-left text-sm px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50">
              {r}
            </button>
          ))}
        </div>
        <button onClick={onCancel} className="mt-3 w-full text-sm text-slate-500 py-2">Cancel</button>
      </div>
    </div>
  )
}

export default function JobSearch() {
  const [lists, setLists] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('needsReview')
  const [skipping, setSkipping] = useState(null) // { record, tab }
  const [undo, setUndo] = useState(null) // { label, record, prev, from, to, index }
  const [busy, setBusy] = useState(false)
  const undoTimer = useRef(null)

  const load = useCallback(async () => {
    try {
      setLists(await fetchJobLists())
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  useEffect(() => () => clearTimeout(undoTimer.current), [])

  function showUndo(info) {
    clearTimeout(undoTimer.current)
    setUndo(info)
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS)
  }

  // Move the card in local state: out of `from` (or replaced in place), into `to`.
  function moveCard(state, { from, to }, record) {
    const next = { ...state }
    if (from === to) {
      next[from] = state[from].map(r => (r.id === record.id ? record : r))
      return next
    }
    next[from] = state[from].filter(r => r.id !== record.id)
    if (to) next[to] = [record, ...state[to].filter(r => r.id !== record.id)]
    return next
  }

  function restoreCard(state, { from, to, index }, original) {
    const next = { ...state }
    if (to && to !== from) next[to] = state[to].filter(r => r.id !== original.id)
    if (from) {
      const without = (to === from ? state[from] : next[from]).filter(r => r.id !== original.id)
      const at = Math.min(index ?? 0, without.length)
      next[from] = [...without.slice(0, at), original, ...without.slice(at)]
    }
    return next
  }

  async function act(kind, record, extra = {}) {
    const plan = planFor(kind, record, extra)
    const index = lists[plan.from].findIndex(r => r.id === record.id)
    const prev = previousValues(record, Object.keys(plan.fields))
    const move = { from: plan.from, to: plan.to, index }

    setLists(s => moveCard(s, move, withFields(record, plan.fields)))
    setBusy(true)
    try {
      await updateJobPosting(record.id, plan.fields)
      showUndo({ label: plan.label, record, prev, ...move })
    } catch (e) {
      setLists(s => restoreCard(s, move, record))
      toast.error(`Could not save: ${e.message}`)
    } finally {
      setBusy(false)
    }
  }

  async function doUndo() {
    if (!undo) return
    clearTimeout(undoTimer.current)
    const { record, prev, from, to, index } = undo
    setUndo(null)
    setLists(s => restoreCard(s, { from, to, index }, record))
    try {
      await updateJobPosting(record.id, prev)
      toast.success('Undone')
    } catch (e) {
      toast.error(`Undo failed: ${e.message}`)
      load()
    }
  }

  const today = centralToday()
  const appliedToday = lists.applied.filter(r => r.fields[FIELDS.APPLIED_ON] === today).length
  const current = lists[tab]
  const tabInfo = TABS.find(t => t.key === tab)

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2"><Briefcase size={20} /> Job Search</h1>
        <p className="text-sm text-slate-500 mt-0.5">{appliedToday} applied today, goal 5</p>
      </div>

      <div className="flex gap-1 bg-slate-100 rounded-lg p-1">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-sm font-medium rounded-md ${tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            {t.label}
            <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${tab === t.key ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-500'}`}>
              {lists[t.key].length}
            </span>
          </button>
        ))}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-600 rounded-full animate-spin" />
        </div>
      ) : current.length === 0 ? (
        <p className="text-center text-sm text-slate-500 py-12">{tabInfo.empty}</p>
      ) : (
        <div className="space-y-3">
          {current.map(r => (
            <JobCard
              key={r.id}
              record={r}
              tab={tab}
              busy={busy}
              onApprove={rec => act('approve', rec)}
              onSkip={rec => setSkipping({ record: rec, tab })}
              onApplied={rec => act('applied', rec)}
            />
          ))}
        </div>
      )}

      {skipping && (
        <SkipPicker
          record={skipping.record}
          onCancel={() => setSkipping(null)}
          onPick={reason => { const s = skipping; setSkipping(null); act('skip', s.record, { reason, tab: s.tab }) }}
        />
      )}

      {undo && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-800 text-white text-sm pl-4 pr-2 py-2 rounded-full shadow-lg flex items-center gap-3">
          <span>{undo.label}</span>
          <button onClick={doUndo} className="text-amber-300 hover:text-amber-100 font-medium px-2 py-1">Undo</button>
        </div>
      )}
    </div>
  )
}
