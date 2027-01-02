import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { TYPE_COLORS } from '../lib/workstreams'
import { LIST_GROUPS, listGroup, byPriority, movedOn, checkedLabel, readAnswer } from '../lib/workstreamList'
import { localYmd } from '../lib/taskDates'
import { ProgressBar } from './WorkstreamTasks'
import WorkstreamQuestion from './WorkstreamQuestion'

// Long answer lists start folded so the other sections stay reachable on a phone.
const SHOW_FIRST = 5

function Row({ ws, place, group, question, tasks, today, showType, onOpen, onAnswer }) {
  const f = ws.fields || {}
  const checked = checkedLabel(f['Last Checked'], today)
  const answered = tasks.questions.filter(q => q.done && q.completedAt === today)
  return (
    <li className={`flex gap-2.5 rounded-xl border bg-white p-3.5 shadow-sm ${group === 'answer' ? 'border-amber-300' : 'border-gray-200'}`}>
      <span className="w-6 flex-shrink-0 text-base font-bold text-gray-400 tabular-nums">{place || ''}</span>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onOpen(ws)} className="flex w-full items-start gap-1 text-left">
          <span className="text-base font-semibold text-gray-900 leading-snug">{f.Name || 'Untitled'}</span>
          <ChevronRight size={18} className="mt-0.5 flex-shrink-0 text-gray-400" />
        </button>
        {f['Works Today'] && <p className="mt-1 text-[15px] text-gray-600 leading-snug whitespace-pre-line">{f['Works Today']}</p>}

        {question && (
          <div className="mt-2.5">
            <WorkstreamQuestion key={question.id} question={question} onAnswer={text => onAnswer(ws, question, text)} />
          </div>
        )}
        {answered.map(q => (
          <p key={q.id} className="mt-2 text-sm text-gray-700">
            <span className="font-semibold text-gray-900">You said:</span> {readAnswer(q.notes) || 'Closed'}
          </p>
        ))}
        {!question && f['Next Action'] && group !== 'done' && (
          <p className="mt-2 text-[15px] text-gray-800 leading-snug whitespace-pre-line">
            <span className="font-semibold">Next:</span> {f['Next Action']}
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-gray-500">
          {group === 'other' && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">Waiting on {f['Waiting On']}</span>}
          {f.Status === 'Blocked' && <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-700">Blocked</span>}
          {showType && f.Type && <span className={`rounded-full px-2 py-0.5 font-medium ${TYPE_COLORS[f.Type] || 'bg-gray-100 text-gray-600'}`}>{f.Type}</span>}
          {movedOn(tasks, today) && <span className="rounded-full bg-green-100 px-2 py-0.5 font-medium text-green-700">Moved today</span>}
          {tasks.total > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <ProgressBar done={tasks.done.length} total={tasks.total} className="w-16" />
              {tasks.done.length} of {tasks.total} tasks
            </span>
          )}
          {group !== 'done' && <span className={checked.stale ? 'font-medium text-amber-700' : ''}>{checked.text}</span>}
        </div>
      </div>
    </li>
  )
}

/**
 * Workstreams in priority order, grouped by who has the next move.
 * Props: records (already filtered by type), places ({ [id]: number }), who ('' | group key | 'moved'),
 *        tasksFor(id), showType, onOpen(record), onAnswer(record, question, text)
 */
export default function WorkstreamList({ records, places, who, tasksFor, showType, onOpen, onAnswer }) {
  const [showAll, setShowAll] = useState(false)
  const today = localYmd()

  const rows = useMemo(() => [...records].sort(byPriority).map(ws => {
    const tasks = tasksFor(ws.id)
    const question = ws.fields?.Status === 'Done' ? null : tasks.questions.find(q => !q.done) || null
    return { ws, tasks, question, group: listGroup(ws.fields, !!question) }
  }), [records, tasksFor])

  const shown = rows.filter(r => !who || (who === 'moved' ? movedOn(r.tasks, today) : r.group === who))
  const asking = shown.filter(r => r.group === 'answer').length

  if (shown.length === 0) {
    return <p className="py-12 text-center font-medium text-gray-700">Nothing matches those filters</p>
  }

  return (
    <div className="space-y-6">
      <p className="text-[15px] text-gray-700">
        {shown.length} {shown.length === 1 ? 'card' : 'cards'}.{' '}
        {asking ? `${asking} ${asking === 1 ? 'needs' : 'need'} your answer.` : 'No questions for you.'}
      </p>
      {LIST_GROUPS.map(({ key, label }) => {
        const inGroup = shown.filter(r => r.group === key)
        if (!inGroup.length) return null
        // Folding one leftover card would save nothing, so only fold two or more.
        const fold = key === 'answer' && !showAll && inGroup.length > SHOW_FIRST + 1
        const visible = fold ? inGroup.slice(0, SHOW_FIRST) : inGroup
        return (
          <section key={key}>
            <h2 className="mb-2.5 text-base font-bold text-gray-900">
              {label} <span className="font-medium text-gray-500">{inGroup.length}</span>
            </h2>
            <ul className="space-y-2.5">
              {visible.map(r => (
                <Row key={r.ws.id} {...r} place={places[r.ws.id]} today={today} showType={showType} onOpen={onOpen} onAnswer={onAnswer} />
              ))}
            </ul>
            {fold && (
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="mt-2.5 w-full min-h-[44px] rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Show {inGroup.length - SHOW_FIRST} more that need an answer
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}
