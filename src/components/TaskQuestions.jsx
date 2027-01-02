import { useState } from 'react'
import { Link } from 'react-router-dom'
import WorkstreamQuestion from './WorkstreamQuestion'

const SHOW_FIRST = 3

/**
 * "Questions for you" at the top of the Tasks page. Each question is a task tied to a workstream.
 * Props: items [{ question (taskView), workstream (record) }] in list order, onAnswer(item, text)
 */
export default function TaskQuestions({ items, onAnswer }) {
  const [showAll, setShowAll] = useState(false)
  if (!items.length) return null
  const fold = !showAll && items.length > SHOW_FIRST + 1
  const visible = fold ? items.slice(0, SHOW_FIRST) : items

  return (
    <section>
      <h2 className="mb-2 text-sm font-bold text-slate-900">
        Questions for you <span className="font-medium text-slate-500">{items.length}</span>
      </h2>
      <ul className="space-y-2.5">
        {visible.map(item => (
          <li key={item.question.id}>
            <Link
              to={`/workstreams?ws=${item.workstream.id}`}
              className="inline-flex min-h-[32px] items-center text-xs font-semibold text-blue-700 hover:underline"
            >
              {item.workstream.fields?.Name || 'Workstream'}
            </Link>
            <WorkstreamQuestion question={item.question} onAnswer={text => onAnswer(item, text)} />
          </li>
        ))}
      </ul>
      {fold && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-2.5 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Show {items.length - SHOW_FIRST} more
        </button>
      )}
    </section>
  )
}
