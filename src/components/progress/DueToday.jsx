import { useState } from 'react'
import { Check } from 'lucide-react'
import { Link } from 'react-router-dom'
import { plural } from '../../lib/progressMath'
import SourceNote from './SourceNote'
import { undoToast } from './undoToast'
import { useSave } from './useSave'

function Task({ task, actions }) {
  const [busy, save] = useSave()
  const done = task.status === 'Done'
  const toggle = () => save(async () => {
    const before = task.status
    await actions.setTask(task, done ? 'To Do' : 'Done')
    undoToast(done ? 'Task reopened' : 'Task done', () => actions.setTask(task, before))
  })
  return (
    <li className="flex items-center gap-2 text-sm">
      <button type="button" disabled={busy} onClick={toggle} aria-pressed={done} aria-label={`${done ? 'Reopen' : 'Mark done'}: ${task.title}`} className="grid h-11 w-11 flex-shrink-0 place-items-center disabled:opacity-50">
        <span className={`grid h-6 w-6 place-items-center rounded-full border-2 ${done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-400 text-transparent'}`}><Check size={14} strokeWidth={3} aria-hidden="true" /></span>
      </button>
      <span className={`min-w-0 break-words ${done ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{task.title || 'Task with no name'}</span>
    </li>
  )
}

/** Tasks due today, outside the five goals. Older ones stay on the Tasks page. */
export default function DueToday({ progress }) {
  const { all, today, actions, retry } = progress
  const [open, setOpen] = useState(false)
  const tasks = all.tasks?.data ?? []
  const due = tasks.filter((t) => t.due === today)
  const left = due.filter((t) => t.status !== 'Done').length
  const older = tasks.filter((t) => t.due < today && t.status !== 'Done').length
  if (!due.length) return all.tasks?.status === 'error' ? <div className="text-sm text-slate-500">Tasks due today: <SourceNote source={all.tasks} onRetry={retry} /></div> : null

  return (
    <div className="rounded-xl border border-slate-100 bg-white shadow-sm">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm text-slate-900">
        <span>{left ? <><strong>Also due today:</strong> {plural(left, 'task')}</> : <strong>Tasks due today are done</strong>}</span>
        <span className="font-semibold text-blue-600">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="px-3 pb-3">
          <ul>{due.map((t) => <Task key={t.id} task={t} actions={actions} />)}</ul>
          {older > 0 && <p className="px-1 text-sm text-slate-500">{plural(older, 'older task is', 'older tasks are')} on the <Link to="/tasks" className="font-semibold text-blue-600">Tasks page</Link>.</p>}
          <SourceNote source={all.tasks} onRetry={retry} />
        </div>
      )}
    </div>
  )
}
