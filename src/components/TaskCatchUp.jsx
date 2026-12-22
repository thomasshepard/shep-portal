import { useState, useEffect, useCallback } from 'react'
import { X, Sun, CalendarClock, CalendarX, Check, ChevronRight } from 'lucide-react'
import { FIELDS } from '../lib/tasks'
import { localYmd, daysUntil, catchUpKeyAction } from '../lib/taskDates'

const safeStr = (v) => (v == null ? '' : String(v))

const ACTIONS = [
  { key: 'today',    label: 'Today',     hint: 'T', icon: <Sun size={18} />,           cls: 'bg-amber-50 text-amber-700 border-amber-200 hover:border-amber-400' },
  { key: 'nextWeek', label: 'Next week', hint: 'W', icon: <CalendarClock size={18} />, cls: 'bg-blue-50 text-blue-700 border-blue-200 hover:border-blue-400' },
  { key: 'noDate',   label: 'No date',   hint: 'S', icon: <CalendarX size={18} />,     cls: 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400' },
  { key: 'done',     label: 'Done',      hint: 'D', icon: <Check size={18} />,         cls: 'bg-green-50 text-green-700 border-green-200 hover:border-green-400' },
]

/**
 * Walks overdue tasks one at a time: Today, Next week, No date or Done.
 *
 * Props:
 *   queueIds  — task ids to walk, fixed when the dialog opened (so the order doesn't shift)
 *   tasksById — live lookup of tasks (id → record)
 *   onAction  — (task, actionKey) => void   ('today' | 'nextWeek' | 'noDate' | 'done')
 *   onMoveAllToday — (tasks) => Promise<void>
 *   onClose   — () => void
 */
export default function TaskCatchUp({ queueIds, tasksById, onAction, onMoveAllToday, onClose }) {
  const [index,      setIndex]      = useState(0)
  const [handled,    setHandled]    = useState(0)
  const [confirmAll, setConfirmAll] = useState(false)
  const [movingAll,  setMovingAll]  = useState(false)

  const total = queueIds.length
  const task  = index < total ? tasksById[queueIds[index]] : null
  const remaining = queueIds.slice(index).map(id => tasksById[id]).filter(Boolean)
  const finished = index >= total

  const act = useCallback((key) => {
    if (!task) return
    onAction(task, key)
    setHandled(h => h + 1)
    setConfirmAll(false)
    setIndex(i => i + 1)
  }, [task, onAction])

  const skip = useCallback(() => {
    setConfirmAll(false)
    setIndex(i => i + 1)
  }, [])

  async function moveAll() {
    setMovingAll(true)
    try {
      await onMoveAllToday(remaining)
      setHandled(h => h + remaining.length)
      setIndex(total)
    } finally {
      setMovingAll(false)
      setConfirmAll(false)
    }
  }

  // Keyboard: T, W, S, D act; → skips; Esc closes
  useEffect(() => {
    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
      if (finished || movingAll) return
      if (e.key === 'ArrowRight') { e.preventDefault(); skip(); return }
      const action = catchUpKeyAction(e.key)
      if (action) { e.preventDefault(); act(action) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [act, skip, onClose, finished, movingAll])

  // Lock page scroll while open
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // A task deleted elsewhere while the dialog is open: move past it
  useEffect(() => {
    if (index < total && !tasksById[queueIds[index]]) setIndex(i => i + 1)
  }, [index, total, tasksById, queueIds])

  const title   = task ? safeStr(task.fields[FIELDS.TITLE]) : ''
  const dueStr  = task ? safeStr(task.fields[FIELDS.DUE_DATE]) : ''
  const late    = dueStr ? -daysUntil(dueStr, localYmd()) : 0
  const module  = task ? (safeStr(task.fields[FIELDS.MODULE]) || 'Manual') : ''
  const body    = task ? safeStr(task.fields[FIELDS.BODY]) : ''

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Catch up on overdue tasks"
        className="fixed z-50 bg-white shadow-2xl flex flex-col
          inset-x-0 bottom-0 rounded-t-2xl max-h-[92vh]
          md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[460px] md:rounded-2xl"
      >
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-3 md:hidden flex-shrink-0" />

        {/* Header */}
        <div className="flex items-center gap-2 px-5 pt-4 pb-2">
          <h2 className="text-base font-bold text-slate-900">Catch up</h2>
          {!finished && (
            <span className="text-xs text-slate-400 tabular-nums">{Math.min(index + 1, total)} of {total}</span>
          )}
          <button
            onClick={onClose}
            aria-label="Close"
            className="ml-auto p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X size={16} />
          </button>
        </div>

        {/* Progress bar */}
        <div className="mx-5 h-1 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full bg-green-500 transition-all" style={{ width: `${total ? (Math.min(index, total) / total) * 100 : 100}%` }} />
        </div>

        {finished ? (
          <div className="px-5 py-10 text-center">
            <p className="text-2xl mb-2">✨</p>
            <p className="text-sm font-semibold text-slate-700">All caught up</p>
            <p className="text-xs text-slate-400 mt-1">
              {handled} of {total} task{total !== 1 ? 's' : ''} sorted
            </p>
            <button onClick={onClose} className="mt-4 text-sm font-medium px-4 py-2 rounded-full bg-slate-900 text-white">
              Close
            </button>
          </div>
        ) : task ? (
          <div className="px-5 pt-4 pb-5 overflow-y-auto">
            {/* The task */}
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-[11px] font-medium text-slate-400 mb-1">
                {module} · <span className="text-red-600">{late} day{late !== 1 ? 's' : ''} late</span>
              </p>
              <p className="text-base font-semibold text-slate-900 break-words">{title || '(untitled)'}</p>
              {body && <p className="text-xs text-slate-500 mt-1.5 line-clamp-3 whitespace-pre-line">{body}</p>}
            </div>

            {/* Choices: big 2×2 buttons on phones, a row on desktop */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-4">
              {ACTIONS.map(({ key, label, hint, icon, cls }) => (
                <button
                  key={key}
                  onClick={() => act(key)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-4 md:py-3 text-sm font-semibold transition-colors ${cls}`}
                >
                  {icon}
                  {label}
                  <kbd className="hidden md:inline text-[10px] font-mono font-normal opacity-60">{hint}</kbd>
                </button>
              ))}
            </div>

            {/* Skip + Move all */}
            <div className="flex items-center gap-3 mt-4">
              <button onClick={skip} className="flex items-center gap-0.5 text-xs text-slate-500 hover:text-slate-700">
                Skip <ChevronRight size={12} />
              </button>
              <div className="ml-auto">
                {confirmAll ? (
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-slate-600">Move {remaining.length} to today?</span>
                    <button onClick={() => setConfirmAll(false)} disabled={movingAll} className="text-xs text-slate-500 px-2 py-1 rounded hover:bg-slate-100">Cancel</button>
                    <button onClick={moveAll} disabled={movingAll} className="text-xs font-semibold px-3 py-1 rounded-lg bg-amber-600 text-white disabled:opacity-50">
                      {movingAll ? 'Moving…' : 'Move'}
                    </button>
                  </span>
                ) : (
                  <button
                    onClick={() => setConfirmAll(true)}
                    className="text-xs font-medium text-amber-700 hover:text-amber-800 underline-offset-2 hover:underline"
                  >
                    Move all {remaining.length} to today
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </>
  )
}
