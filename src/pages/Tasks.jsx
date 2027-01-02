import { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Plus, ChevronLeft, ChevronDown, Star, Trash2, ExternalLink, Copy, Check, Search, X, Maximize2, Mail, Bot, Calendar, Tag, AtSign } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { fetchTasks, fetchTaskById, createTask, updateTask, updateTasksBatch, deleteTask, reassignTask, dismissLinkedNotification, FIELDS } from '../lib/tasks'
import { localYmd, addDaysYmd, nextWeekYmd, daysUntil, overdueTier } from '../lib/taskDates'
import { parseQuickAdd, initials, isAgentProfile } from '../lib/taskText'
import { notify } from '../lib/notifications'
import { resolveActionUrl } from '../lib/actionUrl'
import TaskDrawer from '../components/TaskDrawer'
import TaskCatchUp from '../components/TaskCatchUp'
import TaskQuestions from '../components/TaskQuestions'
import { WorkstreamNames } from '../components/workstreamNames'
import { fetchAllRecords, updateRecord } from '../lib/airtable'
import { WS_BASE_ID, WS_TABLE, changeById, taskView } from '../lib/workstreams'
import { NOT_YET, answerChange, answerNotes, byPriority, changeByName, isQuestionKey } from '../lib/workstreamList'

// ── Helpers ───────────────────────────────────────────────────────────────────
const safeStr = (v) => (v == null ? '' : String(v))
const arr     = (v) => (Array.isArray(v) ? v : [])

// ── Constants ─────────────────────────────────────────────────────────────────
const MODULES = ['All', 'Happy Cuts', 'Properties', 'LLC', 'Manual']

const TABS = [
  { key: 'todo',        label: 'To Do',      status: 'To Do'       },
  { key: 'in_progress', label: 'In Progress', status: 'In Progress' },
  { key: 'done',        label: 'Done',        status: 'Done'        },
]

const STATUS_CONFIG = {
  'To Do':       { pillCls: 'bg-slate-100 text-slate-600', flashCls: 'bg-slate-500/80',  icon: '↩', label: 'To Do'       },
  'In Progress': { pillCls: 'bg-blue-100 text-blue-700',   flashCls: 'bg-blue-500/80',   icon: '→', label: 'In Progress' },
  'Done':        { pillCls: 'bg-green-100 text-green-700', flashCls: 'bg-green-500/80',  icon: '✓', label: 'Done'        },
}
const ALL_STATUSES = ['To Do', 'In Progress', 'Done']

const MODULE_ACCENT = {
  'Happy Cuts': 'bg-emerald-500',
  'Properties': 'bg-blue-500',
  'LLC':        'bg-violet-500',
  'Backlog':    'bg-cyan-500',
  'Manual':     'bg-slate-400',
}
const MODULE_TEXT = {
  'Happy Cuts': 'text-emerald-600',
  'Properties': 'text-blue-600',
  'LLC':        'text-violet-600',
  'Backlog':    'text-cyan-600',
  'Manual':     'text-slate-500',
}
const MODULE_PILL_BG = {
  'Happy Cuts': 'bg-emerald-100 text-emerald-700',
  'Properties': 'bg-blue-100 text-blue-700',
  'LLC':        'bg-violet-100 text-violet-700',
  'Backlog':    'bg-cyan-100 text-cyan-700',
  'Manual':     'bg-slate-100 text-slate-600',
}

const DONE_BUCKET_KEYS = ['Today', 'This week', 'This month', 'Older']
const DEFAULT_BUCKETS  = { Today: true, 'This week': true, 'This month': false, Older: false }

// ── Due-date chip ──────────────────────────────────────────────────────────────
// Overdue badges are tiered so a task 1 day late doesn't look like one 225 days late:
// red 1 to 7 days, amber 8 to 30, gray "Stale" past 30. tabular-nums lines the counts up.
const OVERDUE_CHIP = {
  recent: { word: 'Overdue', cls: 'text-red-600 bg-red-50 tabular-nums' },
  aging:  { word: 'Overdue', cls: 'text-amber-700 bg-amber-100 tabular-nums' },
  stale:  { word: 'Stale',   cls: 'text-slate-500 bg-slate-100 tabular-nums' },
}
function dueDateChip(dateStr) {
  if (!dateStr) return null
  const due   = new Date(dateStr + 'T00:00:00')
  const diff  = daysUntil(dateStr, localYmd())
  if (diff == null) return null
  if (diff < 0) {
    const { word, cls } = OVERDUE_CHIP[overdueTier(-diff)]
    return { label: `${word} ${-diff}d`, cls, title: `Due ${due.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}` }
  }
  if (diff === 0) return { label: 'Due today',  cls: 'text-amber-600 bg-amber-50' }
  if (diff === 1) return { label: 'Tomorrow',   cls: 'text-amber-600 bg-amber-50' }
  if (diff <= 7)  return { label: `${diff}d left`, cls: 'text-amber-600 bg-amber-50' }
  const d = due.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  return { label: d, cls: 'text-slate-500 bg-slate-100' }
}

function isOverdue(dateStr) {
  if (!dateStr) return false
  const today = new Date(); today.setHours(0,0,0,0)
  return new Date(dateStr + 'T00:00:00') < today
}

function fmtCompletedDate(dateStr) {
  if (!dateStr) return null
  return `Completed ${new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

// ── Search + list helpers ──────────────────────────────────────────────────────
function searchWords(query) {
  return query.toLowerCase().split(/\s+/).filter(Boolean)
}

// Every word must appear somewhere in the title, description, notes, module or due date.
function taskMatches(task, words) {
  const f = task.fields
  const hay = [
    safeStr(f[FIELDS.TITLE]),
    safeStr(f[FIELDS.BODY]),
    safeStr(f[FIELDS.NOTES]),
    safeStr(f[FIELDS.MODULE]) || 'Manual',
    safeStr(f[FIELDS.DUE_DATE]),
  ].join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}

const NO_DUE = '9999-12-31'
const dueKey = (task) => safeStr(task.fields[FIELDS.DUE_DATE]) || NO_DUE

// Due date ascending (no date last), starred first on the same date.
function compareDue(a, b) {
  const d = dueKey(a).localeCompare(dueKey(b))
  if (d !== 0) return d
  return (b.fields[FIELDS.TODAY] === true ? 1 : 0) - (a.fields[FIELDS.TODAY] === true ? 1 : 0)
}

const DUE_GROUPS = ['Overdue', 'Today', 'Next 7 days', 'Later', 'No due date']
const DUE_GROUP_CLS = {
  'Overdue':     'text-red-600',
  'Today':       'text-amber-600',
  'Next 7 days': 'text-amber-600',
  'Later':       'text-slate-500',
  'No due date': 'text-slate-400',
}

function dueGroup(dateStr) {
  if (!dateStr) return 'No due date'
  const today = new Date(); today.setHours(0,0,0,0)
  const diff  = Math.round((new Date(dateStr + 'T00:00:00') - today) / 86400000)
  if (diff < 0)  return 'Overdue'
  if (diff === 0) return 'Today'
  if (diff <= 7) return 'Next 7 days'
  return 'Later'
}

// ── Copy helpers ──────────────────────────────────────────────────────────────
function taskCopyText(task) {
  const title  = safeStr(task.fields[FIELDS.TITLE])
  const module = safeStr(task.fields[FIELDS.MODULE]) || 'Manual'
  const status = safeStr(task.fields[FIELDS.STATUS])
  const due    = safeStr(task.fields[FIELDS.DUE_DATE])
  const body   = safeStr(task.fields[FIELDS.BODY])
  const notes  = safeStr(task.fields[FIELDS.NOTES])
  return [
    title,
    `Module: ${module}  Status: ${status}  Due: ${due || 'none'}`,
    body  ? body          : null,
    notes ? `Notes: ${notes}` : null,
  ].filter(Boolean).join('\n')
}

async function copyToClipboard(text) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text)
  } else {
    const ta = document.createElement('textarea')
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.focus(); ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
  }
}

// ── Done bucketing ────────────────────────────────────────────────────────────
function bucketDoneTasks(tasks) {
  const today    = new Date(); today.setHours(0,0,0,0)
  const weekAgo  = new Date(today); weekAgo.setDate(today.getDate() - 7)
  const monthAgo = new Date(today); monthAgo.setDate(today.getDate() - 30)

  const out = { Today: [], 'This week': [], 'This month': [], Older: [] }
  for (const task of tasks) {
    const raw = safeStr(task.fields[FIELDS.COMPLETED_AT])
    if (!raw) { out.Older.push(task); continue }
    const d = new Date(raw + 'T00:00:00')
    if (d >= today)      out.Today.push(task)
    else if (d >= weekAgo)  out['This week'].push(task)
    else if (d >= monthAgo) out['This month'].push(task)
    else                    out.Older.push(task)
  }
  const desc = (a, b) => safeStr(b.fields[FIELDS.COMPLETED_AT]).localeCompare(safeStr(a.fields[FIELDS.COMPLETED_AT]))
  for (const arr of Object.values(out)) arr.sort(desc)
  return out
}

// ── Toast ─────────────────────────────────────────────────────────────────────
// toast = { id, message, actionLabel?, onAction?, duration? }
function Toast({ toast, onDone }) {
  const { id, message, actionLabel, onAction, duration = 2500 } = toast
  useEffect(() => { const t = setTimeout(onDone, duration); return () => clearTimeout(t) }, [id, duration, onDone])
  return (
    <div
      role="status"
      className="fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-[60] bg-slate-800 text-white text-sm pl-4 pr-2 py-2 rounded-full shadow-lg whitespace-nowrap flex items-center gap-3"
      style={actionLabel ? undefined : { paddingRight: '1rem' }}
    >
      <span>{message}</span>
      {actionLabel && (
        <button
          onClick={() => { onAction?.(); onDone() }}
          className="text-amber-300 font-semibold px-2 py-0.5 rounded-full hover:bg-white/10"
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}

// ── Smart quick add preview ───────────────────────────────────────────────────
// Shows what "Pick up lumber tomorrow #Properties @Tony" will turn into.
const QUICK_CATEGORIES = MODULES.filter(m => m !== 'All')

function QuickAddPreview({ parsed, className = '' }) {
  if (!parsed || (!parsed.dueDate && !parsed.module && !parsed.assigneeId)) return null
  return (
    <div className={`flex flex-wrap items-center gap-1.5 text-[11px] ${className}`}>
      {parsed.dueDate && (
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">
          <Calendar size={10} /> {parsed.dueLabel}
        </span>
      )}
      {parsed.module && (
        <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full ${MODULE_PILL_BG[parsed.module] || MODULE_PILL_BG['Manual']}`}>
          <Tag size={10} /> {parsed.module}
        </span>
      )}
      {parsed.assigneeId && (
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
          <AtSign size={10} /> {parsed.assigneeName}
        </span>
      )}
    </div>
  )
}

// ── AddTaskDialog ─────────────────────────────────────────────────────────────
// The title takes the same shortcuts as Quick add (today, tomorrow, next week, #Category,
// @Person for admins). Anything picked with the buttons below wins over the typed shortcut.
function AddTaskDialog({ onClose, onAdd, otherUsers = [], parseOpts }) {
  const [title,          setTitle]          = useState('')
  const [dueDate,        setDueDate]        = useState('')
  const [assignUserId,   setAssignUserId]   = useState(undefined) // undefined = not picked, null = me
  const [saving,         setSaving]         = useState(false)
  const titleRef = useRef(null)

  useEffect(() => { titleRef.current?.focus() }, [])

  function setPreset(days) {
    setDueDate(addDaysYmd(localYmd(), days))
  }

  const parsed = parseQuickAdd(title, parseOpts)
  const effectiveAssignee = assignUserId !== undefined ? assignUserId : parsed.assigneeId
  const assigningOther    = !!effectiveAssignee && effectiveAssignee !== parseOpts?.meId

  async function handleSubmit(e) {
    e.preventDefault()
    if (!title.trim() || saving) return
    const finalTitle = parsed.title || title.trim()
    setSaving(true)
    await onAdd({
      title: finalTitle,
      dueDate: dueDate || parsed.dueDate || undefined,
      assignUserId: effectiveAssignee,
      module: parsed.module || undefined,
    })
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end md:justify-center md:items-center md:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" />
      <div
        className="relative bg-white w-full rounded-t-3xl px-5 pt-4 pb-10 md:rounded-2xl md:max-w-md md:pb-6 md:shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-5 md:hidden" />
        <h2 className="text-base font-bold text-slate-900 mb-4">New Task</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            ref={titleRef}
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Pick up lumber tomorrow #Properties"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400"
            onKeyDown={e => e.key === 'Enter' && handleSubmit(e)}
          />
          <QuickAddPreview parsed={parsed} className="-mt-1" />
          <div>
            <label className="text-xs text-slate-500 block mb-1.5">Due date (optional)</label>
            {/* Presets */}
            <div className="flex gap-2 mb-2">
              {[['Today', 0], ['Tomorrow', 1], ['Next week', 7]].map(([label, days]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setPreset(days)}
                  className={`flex-1 text-xs font-medium px-2 py-1.5 rounded-lg border transition-colors ${
                    (dueDate || parsed.dueDate) === addDaysYmd(localYmd(), days)
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="date"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
          </div>
          {/* Assign to (admin only, when other users exist) */}
          {otherUsers.length > 0 && (
            <div>
              <label className="text-xs text-slate-500 block mb-1.5">Assign to</label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setAssignUserId(null)}
                  className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${
                    !assigningOther
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  Me
                </button>
                {otherUsers.map(u => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setAssignUserId(u.id)}
                    className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${
                      effectiveAssignee === u.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {u.full_name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            type="submit"
            disabled={!title.trim() || saving}
            className="w-full bg-slate-900 text-white rounded-lg py-2.5 text-sm font-medium disabled:opacity-40"
          >
            {saving ? 'Adding…' : assigningOther ? 'Add & Assign' : 'Add Task'}
          </button>
        </form>
      </div>
    </div>
  )
}

// ── TaskCard ──────────────────────────────────────────────────────────────────
function TaskCard({ task, flashStatus, isJustAdded, nudgeNotes, onStatusChange, onStarToggle, onDelete, onNotesChange, onDueDateChange, onTitleChange, onBodyChange, onToast, onOpenDrawer }) {
  const [expanded,    setExpanded]    = useState(false)
  const [localNotes,  setLocalNotes]  = useState(safeStr(task.fields[FIELDS.NOTES]))
  const [localDue,    setLocalDue]    = useState(safeStr(task.fields[FIELDS.DUE_DATE]))
  const [localTitle,  setLocalTitle]  = useState(safeStr(task.fields[FIELDS.TITLE]))
  const [localBody,   setLocalBody]   = useState(safeStr(task.fields[FIELDS.BODY]))
  const [savingNotes, setSavingNotes] = useState(false)
  const [savingTitle, setSavingTitle] = useState(false)
  const [savingBody,  setSavingBody]  = useState(false)
  const [copied,       setCopied]       = useState(false)
  const [swipeDel,     setSwipeDel]     = useState(false)
  const [notesPulsing, setNotesPulsing] = useState(false)
  const touchStart = useRef(null)

  const status    = safeStr(task.fields[FIELDS.STATUS])
  const title     = safeStr(task.fields[FIELDS.TITLE])
  const module    = safeStr(task.fields[FIELDS.MODULE]) || 'Manual'
  const dueStr    = safeStr(task.fields[FIELDS.DUE_DATE])
  const body      = safeStr(task.fields[FIELDS.BODY])
  const actionLink = resolveActionUrl(task.fields[FIELDS.ACTION_URL], import.meta.env.BASE_URL)
  const isStarred = task.fields[FIELDS.TODAY] === true
  const workstreamName = useContext(WorkstreamNames)[task.fields[FIELDS.WORKSTREAM]]
  const isDone    = status === 'Done'
  const completedLabel = isDone ? fmtCompletedDate(safeStr(task.fields[FIELDS.COMPLETED_AT])) : null

  const chip        = dueDateChip(dueStr)
  const accent      = MODULE_ACCENT[module] || MODULE_ACCENT['Manual']
  const modulePillCls = MODULE_PILL_BG[module] || MODULE_PILL_BG['Manual']
  const flashCfg    = flashStatus ? STATUS_CONFIG[flashStatus] : null

  async function handleCopy(e) {
    e.stopPropagation()
    try {
      await copyToClipboard(taskCopyText(task))
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
      onToast('Copied to clipboard')
    } catch { onToast('Copy failed') }
  }

  async function handleCopyLink(e) {
    e.stopPropagation()
    const url = `https://thomasshepard.github.io/shep-portal/#/tasks/${task.id}`
    try {
      await copyToClipboard(url)
      onToast('Link copied')
    } catch { onToast('Copy failed') }
  }

  async function saveNotes() {
    if (localNotes === safeStr(task.fields[FIELDS.NOTES])) return
    setSavingNotes(true)
    await onNotesChange(task.id, localNotes)
    setSavingNotes(false)
  }

  async function saveTitle() {
    const trimmed = localTitle.trim()
    if (!trimmed || trimmed === safeStr(task.fields[FIELDS.TITLE])) return
    setSavingTitle(true)
    await onTitleChange(task.id, trimmed)
    setSavingTitle(false)
  }

  async function saveBody() {
    if (localBody === safeStr(task.fields[FIELDS.BODY])) return
    setSavingBody(true)
    await onBodyChange(task.id, localBody)
    setSavingBody(false)
  }

  function setDuePreset(days) {
    const d = new Date(); d.setDate(d.getDate() + days)
    const val = d.toISOString().slice(0, 10)
    setLocalDue(val)
    onDueDateChange(task.id, val)
  }

  function handleDueChange(val) {
    setLocalDue(val)
    onDueDateChange(task.id, val || null)
  }

  // Swipe-to-act (mobile only)
  function onTouchStart(e) {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  function onTouchEnd(e) {
    if (!touchStart.current || window.innerWidth >= 768) return
    const dx = e.changedTouches[0].clientX - touchStart.current.x
    const dy = Math.abs(e.changedTouches[0].clientY - touchStart.current.y)
    touchStart.current = null
    if (dy > 30) return
    if (dx > 80 && status !== 'Done') { onStatusChange(task, 'Done'); return }
    if (dx < -80) setSwipeDel(true)
  }

  useEffect(() => {
    if (nudgeNotes) {
      const tOpen = setTimeout(() => { setExpanded(true); setNotesPulsing(true) }, 0)
      const tStop = setTimeout(() => setNotesPulsing(false), 3000)
      return () => { clearTimeout(tOpen); clearTimeout(tStop) }
    }
  }, [nudgeNotes])

  const entranceStyle = isJustAdded
    ? { animation: 'taskEnter 0.7s ease-out forwards' }
    : undefined

  return (
    <div
      id={`task-${task.id}`}
      className="relative isolate bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden mb-2"
      style={entranceStyle}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Flash overlay */}
      {flashCfg && (
        <div
          className={`absolute inset-0 z-10 ${flashCfg.flashCls} flex items-center justify-center rounded-xl`}
          style={{ animation: 'taskFlash 0.68s ease-out forwards' }}
        >
          <span className="text-white font-bold" style={{ fontSize: '2rem', animation: 'taskFlashIcon 0.4s cubic-bezier(0.34,1.56,0.64,1) forwards' }}>
            {flashCfg.icon}
          </span>
        </div>
      )}

      {/* Left accent */}
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${accent}`} />

      <div className="pl-3 pr-2 pt-2 pb-2">
        {/* Title + row buttons */}
        <div className="flex items-start gap-1">
          <button className="flex-1 min-w-0 text-left pt-1" onClick={() => setExpanded(e => !e)}>
            <p className={`text-sm font-medium leading-snug break-words ${isDone ? 'line-through text-slate-400' : 'text-slate-800'}`}>
              {title}
            </p>
          </button>
          {/* Row buttons: copy-link + copy-content + maximize + star. In the flow beside the title
            (not absolutely positioned) so long titles wrap before them instead of running under them. */}
          <div className="flex items-center gap-0.5 flex-shrink-0 -mt-1.5 -mr-1">
            <button
              onClick={handleCopyLink}
              className="p-1.5 rounded-md text-slate-300 hover:text-slate-500 hover:bg-slate-50 transition-colors"
              aria-label="Copy link to task"
              style={{ minWidth: 36, minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            </button>
            <button
              onClick={handleCopy}
              className="p-1.5 rounded-md text-slate-300 hover:text-slate-500 hover:bg-slate-50 transition-colors"
              aria-label="Copy task"
              style={{ minWidth: 36, minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              {copied
                ? <Check size={13} className="text-green-500" />
                : <Copy size={13} />
              }
            </button>
            {onOpenDrawer && (
              <button
                onClick={e => { e.stopPropagation(); onOpenDrawer(task.id) }}
                className="p-1.5 rounded-md text-slate-300 hover:text-slate-500 hover:bg-slate-50 transition-colors"
                aria-label="Open task detail"
                style={{ minWidth: 36, minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Maximize2 size={13} />
              </button>
            )}
            <button
              onClick={e => { e.stopPropagation(); onStarToggle(task) }}
              className="p-1.5"
              aria-label={isStarred ? 'Unstar task' : 'Star task'}
              style={{ minWidth: 36, minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Star size={14} className={isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-amber-300'} />
            </button>
          </div>
        </div>

        {/* Meta row */}
        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${modulePillCls}`}>{module}</span>
          {chip && !isDone && (
            <span title={chip.title} className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${chip.cls}`}>{chip.label}</span>
          )}
          {isDone && completedLabel && (
            <span className="text-[11px] text-slate-400">{completedLabel}</span>
          )}
          {actionLink && (
            <a
              href={actionLink.href}
              {...(actionLink.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className={`text-[11px] font-medium flex items-center gap-0.5 ${MODULE_TEXT[module] || 'text-slate-500'}`}
              onClick={e => e.stopPropagation()}
            >
              {workstreamName || 'Open'} {actionLink.external && <ExternalLink size={10} />}
            </a>
          )}
        </div>

        {/* Inline status pills */}
        <div className="flex gap-1 mt-2 flex-wrap">
          {ALL_STATUSES.map(s => {
            const active = s === status
            return (
              <button
                key={s}
                onClick={e => { e.stopPropagation(); if (s !== status) onStatusChange(task, s) }}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                  active
                    ? s === 'To Do'       ? 'bg-slate-800  text-white border-slate-800'
                    : s === 'In Progress' ? 'bg-blue-600   text-white border-blue-600'
                    :                       'bg-green-600  text-white border-green-600'
                    : 'bg-white text-slate-400 border-slate-200 hover:border-slate-400 hover:text-slate-600'
                }`}
              >
                {STATUS_CONFIG[s].label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Expanded section */}
      {expanded && (
        <div className="border-t border-slate-100 px-3 py-3 space-y-3">
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1">Title</label>
            <input
              value={localTitle}
              onChange={e => setLocalTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur() } }}
              className="w-full text-sm border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300"
            />
            {savingTitle && <p className="text-[10px] text-slate-400 mt-0.5">Saving…</p>}
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1">Description</label>
            <textarea
              value={localBody}
              onChange={e => setLocalBody(e.target.value)}
              onBlur={saveBody}
              rows={2}
              placeholder="Add description…"
              className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300 resize-none"
            />
            {savingBody && <p className="text-[10px] text-slate-400 mt-0.5">Saving…</p>}
          </div>

          {/* Due date editor */}
          {!isDone && (
            <div>
              <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1.5">Due Date</label>
              <div className="flex gap-1.5 mb-1.5">
                {[['Today', 0], ['Tomorrow', 1], ['Next week', 7]].map(([label, days]) => {
                  const val = (() => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0,10) })()
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setDuePreset(days)}
                      className={`flex-1 text-[11px] font-medium px-1.5 py-1 rounded-md border transition-colors ${
                        localDue === val
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              <div className="flex gap-1.5 items-center">
                <input
                  type="date"
                  value={localDue}
                  onChange={e => handleDueChange(e.target.value)}
                  className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
                {localDue && (
                  <button
                    type="button"
                    onClick={() => handleDueChange('')}
                    className="text-[11px] text-slate-400 hover:text-red-500 px-1.5 py-1 rounded border border-slate-200 hover:border-red-300 transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}

          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1">Notes and updates</label>
            <textarea
              value={localNotes}
              onChange={e => setLocalNotes(e.target.value)}
              onBlur={saveNotes}
              rows={3}
              placeholder="Add notes…"
              className={`w-full text-xs border rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 resize-none ${notesPulsing ? 'ring-2 ring-amber-400 border-amber-400 focus:ring-amber-400' : 'border-slate-200 focus:ring-slate-300'}`}
            />
            {notesPulsing && (
              <p className="text-[10px] text-amber-600 mt-0.5 font-medium">
                💡 Add completion notes for this task
              </p>
            )}
            {savingNotes && <p className="text-[10px] text-slate-400 mt-0.5">Saving…</p>}
          </div>
          <div className="flex gap-2">
            <button onClick={() => setExpanded(false)} className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">
              <ChevronLeft size={13} /> Back
            </button>
            <button onClick={() => onDelete(task)} className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700 ml-auto">
              <Trash2 size={13} /> Delete
            </button>
          </div>
        </div>
      )}

      {/* Swipe-left delete confirm */}
      {swipeDel && (
        <div className="border-t border-red-100 bg-red-50 px-3 py-2 flex items-center justify-between gap-2">
          <p className="text-xs text-red-700 font-medium">Delete this task?</p>
          <div className="flex gap-2">
            <button onClick={() => setSwipeDel(false)} className="text-xs text-slate-500 px-2 py-1 rounded hover:bg-slate-100">Cancel</button>
            <button onClick={() => onDelete(task)} className="text-xs bg-red-600 text-white font-semibold px-3 py-1 rounded-lg">Delete</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── DoneBuckets ───────────────────────────────────────────────────────────────
function DoneBuckets({ tasks, doneBuckets, toggleBucket, cardPropsOf }) {
  const buckets = bucketDoneTasks(tasks)
  return (
    <>
      {DONE_BUCKET_KEYS.map(key => {
        const items = buckets[key]
        if (items.length === 0) return null
        const isOpen = doneBuckets[key] ?? DEFAULT_BUCKETS[key]
        return (
          <div key={key} className="mb-1">
            <button
              onClick={() => toggleBucket(key)}
              className="flex items-center gap-1.5 w-full text-left py-1.5 mb-0.5 hover:bg-slate-50 rounded-lg px-1 transition-colors"
            >
              <ChevronDown size={13} className={`text-slate-400 transition-transform flex-shrink-0 ${isOpen ? '' : '-rotate-90'}`} />
              <span className="text-xs font-semibold text-slate-500">{key}</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 ml-0.5">{items.length}</span>
            </button>
            {isOpen && items.map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)}
          </div>
        )
      })}
    </>
  )
}

// ── ModuleGroups ──────────────────────────────────────────────────────────────
const MODULE_ORDER = ['Happy Cuts', 'Properties', 'LLC', 'Manual']

function ModuleGroups({ tasks, collapsedGroups, onToggleGroup, cardPropsOf }) {
  const grouped = {}
  for (const task of tasks) {
    const mod = safeStr(task.fields[FIELDS.MODULE]) || 'Manual'
    if (!grouped[mod]) grouped[mod] = []
    grouped[mod].push(task)
  }
  const modules = [
    ...MODULE_ORDER.filter(m => grouped[m]),
    ...Object.keys(grouped).filter(m => !MODULE_ORDER.includes(m)),
  ]
  if (modules.length === 0) return null
  if (modules.length === 1) {
    return <>{grouped[modules[0]].map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)}</>
  }
  return (
    <>
      {modules.map(mod => {
        const items = grouped[mod]
        const isOpen = !collapsedGroups[mod]
        return (
          <div key={mod} className="mb-2">
            <button
              onClick={() => onToggleGroup(mod)}
              className="flex items-center gap-2 w-full text-left py-1.5 mb-1 hover:bg-slate-50 rounded-lg px-1 transition-colors"
            >
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${MODULE_ACCENT[mod] || 'bg-slate-400'}`} />
              <span className={`text-xs font-semibold ${MODULE_TEXT[mod] || 'text-slate-500'}`}>{mod}</span>
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${MODULE_PILL_BG[mod] || 'bg-slate-100 text-slate-500'} ml-0.5`}>
                {items.length}
              </span>
              <ChevronDown size={12} className={`text-slate-400 ml-auto transition-transform ${isOpen ? '' : '-rotate-90'}`} />
            </button>
            {isOpen && items.map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)}
          </div>
        )
      })}
    </>
  )
}

// ── SearchResults ─────────────────────────────────────────────────────────────
// One list across every status: open tasks by due date, then Done by most recent.
function SearchResults({ tasks, query, cardPropsOf }) {
  const words = searchWords(query)
  const matches = tasks.filter(t => taskMatches(t, words))
  const open = matches.filter(t => safeStr(t.fields[FIELDS.STATUS]) !== 'Done').sort(compareDue)
  const done = matches
    .filter(t => safeStr(t.fields[FIELDS.STATUS]) === 'Done')
    .sort((a, b) => safeStr(b.fields[FIELDS.COMPLETED_AT]).localeCompare(safeStr(a.fields[FIELDS.COMPLETED_AT])))

  if (matches.length === 0) {
    return <p className="text-sm text-slate-400 text-center py-10">No tasks match “{query.trim()}”</p>
  }
  return (
    <div className="max-w-3xl mx-auto">
      <p className="text-xs text-slate-500 mb-2">
        {matches.length} result{matches.length !== 1 ? 's' : ''} across all tasks
      </p>
      {open.length > 0 && (
        <>
          <p className="text-xs font-semibold text-slate-600 mt-1 mb-1.5">Open ({open.length})</p>
          {open.map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)}
        </>
      )}
      {done.length > 0 && (
        <>
          <p className="text-xs font-semibold text-green-700 mt-3 mb-1.5">Done ({done.length})</p>
          {done.map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)}
        </>
      )}
    </div>
  )
}

// ── TaskListRow (desktop list view) ───────────────────────────────────────────
// Completion circle: click completes (with Undo), Shift+click toggles In Progress.
function CompleteCircle({ status, flashStatus, onClick }) {
  const showDone = flashStatus === 'Done' || status === 'Done'
  const inProg   = !showDone && (flashStatus || status) === 'In Progress'
  const label    = inProg ? 'In progress. Click to complete, Shift+click to move back to To Do' : 'Complete task (Shift+click: In progress)'
  return (
    <button
      onClick={onClick}
      onMouseDown={e => { if (e.shiftKey) e.preventDefault() }} // no text selection on Shift+click
      title={label}
      aria-label={label}
      className="group/circle flex items-center justify-center w-7 h-7 rounded-full hover:bg-slate-100"
    >
      <span
        className={`flex items-center justify-center w-[18px] h-[18px] rounded-full border-2 transition-colors ${
          showDone ? 'bg-green-500 border-green-500'
          : inProg ? 'border-blue-500'
          : 'border-slate-300 group-hover/circle:border-green-500'
        }`}
        style={showDone ? { animation: 'taskFlashIcon 0.35s ease-out' } : undefined}
      >
        {showDone
          ? <Check size={11} strokeWidth={3} className="text-white" />
          : inProg
            ? <span className="w-2 h-2 rounded-full bg-blue-500" />
            : <Check size={11} strokeWidth={3} className="text-green-500 opacity-0 group-hover/circle:opacity-60" />}
      </span>
    </button>
  )
}

function TaskListRow({ task, flashStatus, onOpen, onStatusChange, onStarToggle }) {
  const title     = safeStr(task.fields[FIELDS.TITLE])
  const module    = safeStr(task.fields[FIELDS.MODULE]) || 'Manual'
  const status    = safeStr(task.fields[FIELDS.STATUS])
  const dueStr    = safeStr(task.fields[FIELDS.DUE_DATE])
  const actionLink = resolveActionUrl(task.fields[FIELDS.ACTION_URL], import.meta.env.BASE_URL)
  const isStarred = task.fields[FIELDS.TODAY] === true
  const workstreamName = useContext(WorkstreamNames)[task.fields[FIELDS.WORKSTREAM]]
  const chip      = dueDateChip(dueStr)

  function handleCircle(e) {
    if (flashStatus) return // already animating a change
    if (e.shiftKey) onStatusChange(task, status === 'In Progress' ? 'To Do' : 'In Progress')
    else            onStatusChange(task, 'Done')
  }

  return (
    <div
      id={`task-${task.id}`}
      className="group grid grid-cols-[4px_28px_minmax(0,1fr)_6.5rem_7rem_8rem] items-center gap-2 pr-3 py-1.5 hover:bg-slate-50"
    >
      <div className={`self-stretch rounded-r ${MODULE_ACCENT[module] || MODULE_ACCENT['Manual']}`} />
      <CompleteCircle status={status} flashStatus={flashStatus} onClick={handleCircle} />
      <div className="flex items-center gap-1 min-w-0">
        <button
          onClick={() => onOpen(task.id)}
          className={`text-left text-sm truncate hover:underline ${flashStatus === 'Done' ? 'text-slate-400 line-through' : 'text-slate-800 hover:text-slate-950'}`}
          title={title}
        >
          {title}
        </button>
        <button
          onClick={() => onStarToggle(task)}
          className={`flex-shrink-0 flex items-center justify-center w-6 h-6 rounded hover:bg-slate-100 transition-opacity ${
            isStarred ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
          aria-label={isStarred ? 'Remove from Today' : 'Star for Today'}
          title={isStarred ? 'Remove from Today' : 'Star for Today'}
        >
          <Star size={13} className={isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-amber-400'} />
        </button>
      </div>
      <span className={`justify-self-start text-[11px] font-medium px-2 py-0.5 rounded-full truncate max-w-full ${MODULE_PILL_BG[module] || MODULE_PILL_BG['Manual']}`}>
        {module}
      </span>
      <span title={chip?.title} className={`justify-self-start text-[11px] font-medium px-2 py-0.5 rounded-full ${chip ? chip.cls : 'text-slate-300'}`}>
        {chip ? chip.label : 'No date'}
      </span>
      {actionLink ? (
        <a
          href={actionLink.href}
          {...(actionLink.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          title={workstreamName}
          className="justify-self-end max-w-full text-[11px] font-medium flex items-center gap-0.5 text-slate-500 hover:text-slate-800"
        >
          <span className="truncate">{workstreamName || 'Open'}</span> {actionLink.external && <ExternalLink size={10} />}
        </a>
      ) : <span />}
    </div>
  )
}

// ── ListView (desktop) ────────────────────────────────────────────────────────
function ListView({ openTasks, doneTasks, showDone, onToggleDone, doneBuckets, toggleBucket, cardPropsOf, onOpen, onStatusChange, onStarToggle, onAdd, onCatchUp }) {
  const grouped = {}
  for (const task of [...openTasks].sort(compareDue)) {
    const g = dueGroup(safeStr(task.fields[FIELDS.DUE_DATE]))
    if (!grouped[g]) grouped[g] = []
    grouped[g].push(task)
  }

  return (
    <div className="max-w-6xl mx-auto">
      {openTasks.length === 0
        ? <ColEmpty colKey="todo" onAdd={onAdd} />
        : DUE_GROUPS.filter(g => grouped[g]).map(g => (
          <section key={g} className="mb-4">
            <div className="flex items-center gap-3 mb-1.5">
              <h2 className={`text-xs font-semibold ${DUE_GROUP_CLS[g]}`}>
                {g} <span className="text-slate-400 font-normal">({grouped[g].length})</span>
              </h2>
              {g === 'Overdue' && onCatchUp && (
                <button
                  onClick={onCatchUp}
                  className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-red-200 text-red-600 bg-white hover:border-red-400 hover:bg-red-50"
                >
                  Catch up
                </button>
              )}
            </div>
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm divide-y divide-slate-100 overflow-hidden">
              {grouped[g].map(task => (
                <TaskListRow key={task.id} task={task} flashStatus={cardPropsOf(task).flashStatus} onOpen={onOpen} onStatusChange={onStatusChange} onStarToggle={onStarToggle} />
              ))}
            </div>
          </section>
        ))
      }

      <section className="mt-6">
        <button
          onClick={onToggleDone}
          className="flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:bg-slate-100 rounded-lg px-1 py-1"
        >
          <ChevronDown size={14} className={`transition-transform ${showDone ? '' : '-rotate-90'}`} />
          Done
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">{doneTasks.length}</span>
        </button>
        {showDone && (
          <div className="mt-2 max-w-3xl">
            {doneTasks.length === 0
              ? <ColEmpty colKey="done" onAdd={onAdd} />
              : <DoneBuckets tasks={doneTasks} doneBuckets={doneBuckets} toggleBucket={toggleBucket} cardPropsOf={cardPropsOf} />}
          </div>
        )}
      </section>
    </div>
  )
}

// ── Empty column state ────────────────────────────────────────────────────────
function ColEmpty({ colKey, onAdd }) {
  if (colKey === 'todo') return (
    <div className="text-center py-10 text-slate-400">
      <p className="text-2xl mb-2">✨</p>
      <p className="text-sm font-medium text-slate-500">You're all caught up</p>
      <button onClick={onAdd} className="mt-3 text-xs text-slate-500 border border-slate-300 px-3 py-1.5 rounded-lg hover:bg-slate-100">
        + Add a task
      </button>
    </div>
  )
  if (colKey === 'in_progress') return (
    <div className="text-center py-10">
      <p className="text-2xl mb-2">🚀</p>
      <p className="text-sm font-medium text-slate-500">Nothing in flight</p>
    </div>
  )
  return (
    <div className="text-center py-10">
      <p className="text-2xl mb-2">🎯</p>
      <p className="text-sm font-medium text-slate-500">Nothing completed yet</p>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function Tasks() {
  const { session, isAdmin, permissions } = useAuth()
  const canWorkstreams = !!permissions?.can_view_workstreams
  const [wsRecords, setWsRecords] = useState([])
  const { taskId }  = useParams()
  const navigate    = useNavigate()

  const [allTasks,    setAllTasks]    = useState([])
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState(null)
  const [activeCol,   setActiveCol]   = useState('todo')
  const [filter,      setFilter]      = useState('All')
  const [showAdd,     setShowAdd]     = useState(false)
  const [toast,       setToast]       = useState(null)
  const [flashMap,    setFlashMap]    = useState({})
  const [justAddedId, setJustAddedId] = useState(null)
  const [search,      setSearch]      = useState('')
  const [desktopView, setDesktopView] = useState(() => {
    try { return localStorage.getItem('tasks:desktopView') === 'board' ? 'board' : 'list' }
    catch { return 'list' }
  })
  const [showDoneList, setShowDoneList] = useState(false)
  const searchRef = useRef(null)
  const [quickTitle,  setQuickTitle]  = useState('')
  const [doneBuckets, setDoneBuckets] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tasks:doneBuckets')) || DEFAULT_BUCKETS }
    catch { return DEFAULT_BUCKETS }
  })
  const [moduleGroups, setModuleGroups] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tasks:moduleGroups')) || {} }
    catch { return {} }
  })
  const [viewingUserId, setViewingUserId] = useState(null)
  const [otherUsers,    setOtherUsers]    = useState([])
  const [nudgeTaskId,     setNudgeTaskId]     = useState(null)
  const [drawerTask,      setDrawerTask]      = useState(null)
  const [sendingReminder, setSendingReminder] = useState(false)
  const [catchUpIds,      setCatchUpIds]      = useState(null) // ids frozen when Catch up opens
  const pendingDeletes = useRef(new Map()) // task id → { timer, task, index }

  const userId = session?.user?.id

  useEffect(() => {
    if (userId && !viewingUserId) setViewingUserId(userId)
  }, [userId]) // eslint-disable-line

  async function loadTasks() {
    if (!viewingUserId) return
    setLoading(true); setError(null)
    try { setAllTasks(await fetchTasks(viewingUserId)) }
    catch (err) { console.error('[Tasks]', err); setError(err.message || 'Failed to load tasks') }
    finally { setLoading(false) }
  }

  useEffect(() => { loadTasks() }, [viewingUserId]) // eslint-disable-line

  // Workstream names for task rows, and the cards behind "Questions for you".
  // If this fails the page still works: rows say "Open" and questions stay in the list.
  useEffect(() => {
    if (!canWorkstreams) return
    let live = true
    fetchAllRecords(WS_TABLE, {}, WS_BASE_ID).then(({ data }) => { if (live) setWsRecords(data || []) })
    return () => { live = false }
  }, [canWorkstreams])

  const wsNames = useMemo(() => Object.fromEntries(wsRecords.map(r => [r.id, r.fields?.Name || ''])), [wsRecords])

  // Open questions get their own section, on your own list only.
  const questionItems = useMemo(() => {
    if (viewingUserId !== userId) return []
    const byId = Object.fromEntries(wsRecords.map(r => [r.id, r]))
    return allTasks
      .map(taskView)
      .filter(q => !q.done && isQuestionKey(q.sourceKey) && byId[q.workstream] && byId[q.workstream].fields?.Status !== 'Done')
      .map(question => ({ question, workstream: byId[question.workstream] }))
      .sort((a, b) => byPriority(a.workstream, b.workstream))
  }, [allTasks, wsRecords, viewingUserId, userId])
  const questionIds = new Set(questionItems.map(i => i.question.id))

  const patchWs = (id, change) =>
    setWsRecords(prev => prev.map(r => (r.id === id ? { ...r, fields: { ...r.fields, ...changeByName(change) } } : r)))
  const patchTask = (id, fields) =>
    setAllTasks(prev => prev.map(t => (t.id === id ? { ...t, fields: { ...t.fields, ...fields } } : t)))

  async function saveWs(id, next, prev) {
    patchWs(id, next)
    const { error: e } = await updateRecord(WS_TABLE, id, changeById(next), WS_BASE_ID)
    if (e) patchWs(id, prev)
    return !e
  }

  async function handleAnswerQuestion({ question, workstream }, text) {
    const { next, prev } = answerChange(workstream, wsRecords, text)
    if (text === NOT_YET) {
      if (await saveWs(workstream.id, next, prev)) {
        showToast('Moved to the end', { actionLabel: 'Undo', duration: 7000, onAction: () => saveWs(workstream.id, prev, next) })
      } else showToast('Failed to save')
      return
    }
    const today = localYmd()
    const before = allTasks.find(t => t.id === question.id)?.fields || {}
    const done = { [FIELDS.STATUS]: 'Done', [FIELDS.COMPLETED_AT]: today, [FIELDS.NOTES]: answerNotes(text, today, question.notes) }
    const open = {
      [FIELDS.STATUS]: before[FIELDS.STATUS] || 'To Do',
      [FIELDS.COMPLETED_AT]: before[FIELDS.COMPLETED_AT] ?? null,
      [FIELDS.NOTES]: before[FIELDS.NOTES] ?? null,
    }
    patchTask(question.id, done)
    try { await updateTask(question.id, done) }
    catch { patchTask(question.id, open); showToast('Could not save your answer'); return }
    const moved = await saveWs(workstream.id, next, prev)
    showToast(moved ? 'Answer saved' : 'Answer saved, card not moved', {
      actionLabel: 'Undo',
      duration: 7000,
      onAction: async () => {
        patchTask(question.id, open)
        try { await updateTask(question.id, open) }
        catch { patchTask(question.id, done); showToast('Could not undo'); return }
        if (moved) saveWs(workstream.id, prev, next)
      },
    })
  }

  async function handleRemind() {
    if (!viewingUserId || viewingUserId === userId) return
    setSendingReminder(true)
    try {
      const { data, error } = await supabase.functions.invoke('send-task-reminder', {
        body: { userId: viewingUserId },
      })
      if (error) throw error
      if (data?.skipped) {
        showToast('No open tasks to remind about')
      } else {
        const name = otherUsers.find(u => u.id === viewingUserId)?.full_name?.split(' ')[0] || 'User'
        showToast(`Reminder sent to ${name}`)
      }
    } catch (err) {
      console.error('[Tasks] remind failed:', err)
      showToast('Reminder failed — email domain not verified yet')
    } finally {
      setSendingReminder(false)
    }
  }

  // Sync drawer task from URL param (open drawer when /tasks/:taskId)
  useEffect(() => {
    if (!taskId) { setDrawerTask(null); return }
    const found = allTasks.find(t => t.id === taskId)
    if (found) {
      setDrawerTask(found)
    } else {
      fetchTaskById(taskId).then(setDrawerTask).catch(() => setDrawerTask(null))
    }
  }, [taskId]) // eslint-disable-line

  // Keep drawer task in sync with allTasks edits
  useEffect(() => {
    if (!taskId || !drawerTask) return
    const found = allTasks.find(t => t.id === taskId)
    if (found) setDrawerTask(found)
  }, [allTasks]) // eslint-disable-line

  useEffect(() => {
    if (!isAdmin || !userId) return
    supabase
      .from('profiles')
      .select('id, full_name, email')
      .eq('can_view_tasks', true)
      .neq('id', userId)
      .order('full_name')
      .then(({ data }) => setOtherUsers(data || []))
  }, [isAdmin, userId]) // eslint-disable-line

  // 'N' opens the add dialog, '/' jumps to search
  useEffect(() => {
    function onKey(e) {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'n' || e.key === 'N') setShowAdd(true)
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  function toggleBucket(key) {
    setDoneBuckets(prev => {
      const next = { ...prev, [key]: !prev[key] }
      try { localStorage.setItem('tasks:doneBuckets', JSON.stringify(next)) } catch {}
      return next
    })
  }

  function chooseDesktopView(view) {
    setDesktopView(view)
    try { localStorage.setItem('tasks:desktopView', view) } catch { /* private mode */ }
  }

  function toggleModuleGroup(mod) {
    setModuleGroups(prev => {
      const next = { ...prev, [mod]: !prev[mod] }
      try { localStorage.setItem('tasks:moduleGroups', JSON.stringify(next)) } catch {}
      return next
    })
  }

  function byStatus(status) {
    let tasks = allTasks.filter(t => safeStr(t.fields[FIELDS.STATUS]) === status && !questionIds.has(t.id))
    if (filter === 'today') tasks = tasks.filter(t => t.fields[FIELDS.TODAY] === true)
    else if (filter !== 'All') tasks = tasks.filter(t => safeStr(t.fields[FIELDS.MODULE]) === filter)
    return tasks.sort((a, b) =>
      (b.fields[FIELDS.TODAY] === true ? 1 : 0) - (a.fields[FIELDS.TODAY] === true ? 1 : 0)
    )
  }

  const isSearching   = search.trim().length > 0
  const todoCnt       = byStatus('To Do').length
  const inProgressCnt = byStatus('In Progress').length
  const doneCnt       = byStatus('Done').length
  const openCount     = todoCnt + inProgressCnt
  const overdueCount  = allTasks.filter(t =>
    safeStr(t.fields[FIELDS.STATUS]) !== 'Done' && isOverdue(safeStr(t.fields[FIELDS.DUE_DATE]))
  ).length

  // showToast('Saved') or showToast('Task deleted', { actionLabel: 'Undo', onAction, duration })
  const clearToast = useCallback(() => setToast(null), [])
  function showToast(msg, opts = {}) {
    setToast({ id: `${Date.now()}-${Math.random()}`, message: msg, ...opts })
  }

  // Deletes wait a few seconds so they can be undone. If the page unmounts first,
  // run them right away rather than drop them.
  useEffect(() => {
    const pending = pendingDeletes.current
    return () => {
      for (const [id, { timer }] of pending) {
        clearTimeout(timer)
        deleteTask(id).catch(err => console.error('[Tasks] delete on leave failed:', err))
      }
      pending.clear()
    }
  }, [])

  const overdueOpenTasks = [...byStatus('To Do'), ...byStatus('In Progress')]
    .filter(t => isOverdue(safeStr(t.fields[FIELDS.DUE_DATE])))
    .sort(compareDue)
  const tasksById = Object.fromEntries(allTasks.map(t => [t.id, t]))

  function openCatchUp() {
    if (overdueOpenTasks.length === 0) { showToast('Nothing overdue'); return }
    setCatchUpIds(overdueOpenTasks.map(t => t.id))
  }

  function handleCatchUpAction(task, action) {
    const today = localYmd()
    if (action === 'done')     return handleStatusChange(task, 'Done')
    if (action === 'today')    { handleDueDateChange(task.id, today).catch(() => { loadTasks(); showToast('Failed to save') }); showToast('Moved to today') }
    if (action === 'nextWeek') { handleDueDateChange(task.id, nextWeekYmd(today)).catch(() => { loadTasks(); showToast('Failed to save') }); showToast('Moved to next week') }
    if (action === 'noDate')   { handleDueDateChange(task.id, null).catch(() => { loadTasks(); showToast('Failed to save') }); showToast('Due date cleared') }
  }

  async function handleMoveAllToday(tasks) {
    if (tasks.length === 0) return
    const today = localYmd()
    const before = tasks.map(t => ({ id: t.id, fields: { [FIELDS.DUE_DATE]: t.fields[FIELDS.DUE_DATE] || null } }))
    const ids = new Set(tasks.map(t => t.id))
    setAllTasks(prev => prev.map(t => ids.has(t.id) ? { ...t, fields: { ...t.fields, [FIELDS.DUE_DATE]: today } } : t))
    try {
      await updateTasksBatch(tasks.map(t => ({ id: t.id, fields: { [FIELDS.DUE_DATE]: today } })))
      showToast(`Moved ${tasks.length} task${tasks.length !== 1 ? 's' : ''} to today`, {
        actionLabel: 'Undo',
        duration: 6000,
        onAction: async () => {
          const prevDue = Object.fromEntries(before.map(b => [b.id, b.fields[FIELDS.DUE_DATE]]))
          setAllTasks(prev => prev.map(t => t.id in prevDue ? { ...t, fields: { ...t.fields, [FIELDS.DUE_DATE]: prevDue[t.id] } } : t))
          try { await updateTasksBatch(before) }
          catch { loadTasks(); showToast('Undo failed, reloading') }
        },
      })
    } catch (err) {
      console.error('[Tasks] move all failed:', err)
      loadTasks()
      showToast('Some tasks did not move, reloading')
    }
  }

  async function handleStatusChange(task, newStatus) {
    const today  = new Date().toISOString().slice(0, 10)
    const fields = { [FIELDS.STATUS]: newStatus }
    if (newStatus === 'Done') fields[FIELDS.COMPLETED_AT] = today
    else                      fields[FIELDS.COMPLETED_AT] = null

    if (newStatus === 'Done') {
      const currentNotes = task.fields[FIELDS.NOTES]
      if (!currentNotes || String(currentNotes).trim() === '') {
        setNudgeTaskId(task.id)
        setTimeout(() => setNudgeTaskId(null), 3500)
      }
    }

    const updated = { ...task, fields: { ...task.fields, ...fields } }
    setFlashMap(prev => ({ ...prev, [task.id]: newStatus }))
    const TOASTS = { 'Done': '✓ Marked complete', 'In Progress': '→ In progress', 'To Do': '↩ Moved to To Do' }
    const prevStatus = safeStr(task.fields[FIELDS.STATUS]) || 'To Do'
    if (newStatus === 'Done' && prevStatus !== 'Done') {
      showToast(TOASTS.Done, { actionLabel: 'Undo', duration: 5000, onAction: () => handleStatusChange(updated, prevStatus) })
    } else {
      showToast(TOASTS[newStatus] || 'Status updated')
    }

    setTimeout(() => {
      setFlashMap(prev => { const n = { ...prev }; delete n[task.id]; return n })
      setAllTasks(prev => prev.map(t => t.id === task.id ? updated : t))
    }, 680)

    updateTask(task.id, fields).catch(() => {
      showToast('Failed to update — reverting')
      setTimeout(() => setAllTasks(prev => prev.map(t => t.id === task.id ? task : t)), 720)
    })

    if (newStatus === 'Done') {
      const sourceKey = task.fields[FIELDS.SOURCE_KEY]
      if (sourceKey) dismissLinkedNotification(sourceKey).catch(() => {})
    }
  }

  async function handleStarToggle(task) {
    const newVal  = !(task.fields[FIELDS.TODAY] === true)
    const updated = { ...task, fields: { ...task.fields, [FIELDS.TODAY]: newVal } }
    setAllTasks(prev => prev.map(t => t.id === task.id ? updated : t))
    try { await updateTask(task.id, { [FIELDS.TODAY]: newVal }) }
    catch { setAllTasks(prev => prev.map(t => t.id === task.id ? task : t)); showToast('Failed to update') }
  }

  // Delete waits 5 seconds behind an Undo toast before it reaches Airtable.
  function handleDelete(task) {
    if (pendingDeletes.current.has(task.id)) return
    const index = allTasks.findIndex(t => t.id === task.id)
    setAllTasks(prev => prev.filter(t => t.id !== task.id))
    if (taskId === task.id) navigate('/tasks')

    const restore = () => setAllTasks(prev => {
      if (prev.some(t => t.id === task.id)) return prev
      const next = [...prev]
      next.splice(index < 0 ? next.length : Math.min(index, next.length), 0, task)
      return next
    })

    const timer = setTimeout(async () => {
      pendingDeletes.current.delete(task.id)
      try { await deleteTask(task.id) }
      catch { restore(); showToast('Failed to delete task') }
    }, 5000)
    pendingDeletes.current.set(task.id, { timer, task, index })

    showToast('Task deleted', {
      actionLabel: 'Undo',
      duration: 5000,
      onAction: () => {
        const pending = pendingDeletes.current.get(task.id)
        if (!pending) return // already sent
        clearTimeout(pending.timer)
        pendingDeletes.current.delete(task.id)
        restore()
      },
    })
  }

  async function handleNotesChange(recordId, notes) {
    setAllTasks(prev => prev.map(t =>
      t.id === recordId ? { ...t, fields: { ...t.fields, [FIELDS.NOTES]: notes } } : t
    ))
    await updateTask(recordId, { [FIELDS.NOTES]: notes })
  }

  async function handleDueDateChange(recordId, dueDate) {
    const task = allTasks.find(t => t.id === recordId) // capture before optimistic update
    setAllTasks(prev => prev.map(t =>
      t.id === recordId ? { ...t, fields: { ...t.fields, [FIELDS.DUE_DATE]: dueDate || null } } : t
    ))
    await updateTask(recordId, { [FIELDS.DUE_DATE]: dueDate || null })

    if (task) {
      const assigneeId = safeStr(task.fields[FIELDS.USER_ID])
      const title      = safeStr(task.fields[FIELDS.TITLE])
      if (assigneeId && assigneeId !== userId) {
        notify({
          userIds:   assigneeId,
          title:     `Due date changed — "${title}"`,
          body:      dueDate ? `Now due ${dueDate}` : 'Due date cleared',
          module:    'system',
          category:  'tasks',
          severity:  'info',
          actionUrl: `/#/tasks/${recordId}`,
          sourceKey: `task_due_changed:${recordId}:${dueDate || 'cleared'}`,
        }).catch(() => {})
      }
    }
  }

  async function handleUpdate(recordId, fields) {
    setAllTasks(prev => prev.map(t =>
      t.id === recordId ? { ...t, fields: { ...t.fields, ...fields } } : t
    ))
    try { await updateTask(recordId, fields) }
    catch { loadTasks(); showToast('Failed to save') }
  }

  async function handleTitleChange(recordId, title) {
    setAllTasks(prev => prev.map(t =>
      t.id === recordId ? { ...t, fields: { ...t.fields, [FIELDS.TITLE]: title } } : t
    ))
    try { await updateTask(recordId, { [FIELDS.TITLE]: title }) }
    catch { loadTasks(); showToast('Failed to save title') }
  }

  async function handleBodyChange(recordId, body) {
    setAllTasks(prev => prev.map(t =>
      t.id === recordId ? { ...t, fields: { ...t.fields, [FIELDS.BODY]: body } } : t
    ))
    try { await updateTask(recordId, { [FIELDS.BODY]: body }) }
    catch { loadTasks(); showToast('Failed to save description') }
  }

  // People the current user can assign to (admins only) and the quick-add parse options
  const myName    = session?.user?.user_metadata?.full_name || 'Me'
  const assignees = isAdmin && userId ? [{ id: userId, full_name: myName }, ...otherUsers] : []
  const parseOpts = {
    today:      localYmd(),
    categories: QUICK_CATEGORIES,
    people:     isAdmin ? otherUsers.map(u => ({ id: u.id, name: u.full_name || '' })) : [],
    meId:       userId,
  }
  const quickParsed = quickTitle.trim() ? parseQuickAdd(quickTitle, parseOpts) : null

  async function handleReassign(task, newUserId) {
    const oldUserId = safeStr(task.fields[FIELDS.USER_ID])
    if (!newUserId || newUserId === oldUserId) return
    const name = newUserId === userId ? 'you' : (otherUsers.find(u => u.id === newUserId)?.full_name || 'them')
    if (newUserId !== viewingUserId) {
      // It leaves this list: close the drawer and drop it from view
      setAllTasks(prev => prev.filter(t => t.id !== task.id))
      if (taskId === task.id) navigate('/tasks')
    } else {
      setAllTasks(prev => prev.map(t => t.id === task.id ? { ...t, fields: { ...t.fields, [FIELDS.USER_ID]: newUserId } } : t))
    }
    try {
      await reassignTask(task.id, newUserId)
      showToast(`Assigned to ${name}`)
    } catch (err) {
      console.error('[Tasks] reassign failed:', err)
      loadTasks()
      showToast('Failed to reassign')
    }
  }

  async function handleAdd({ title, dueDate, assignUserId, module }) {
    const targetUserId = assignUserId || viewingUserId
    const isAssigning  = targetUserId && targetUserId !== userId
    const byName       = session?.user?.user_metadata?.full_name || session?.user?.email || 'Admin'

    const record = await createTask({
      title,
      dueDate,
      module:           module || 'Manual',
      userId:           targetUserId,
      assignedBy:       isAssigning ? userId : undefined,
      assignedByName:   isAssigning ? byName : undefined,
    })

    // Only add to the visible list if the task belongs to the currently viewed user
    if (targetUserId === viewingUserId) {
      setAllTasks(prev => [...prev, record])
      setActiveCol('todo')
      setJustAddedId(record.id)
      setTimeout(() => setJustAddedId(null), 1200)
      requestAnimationFrame(() => requestAnimationFrame(() => {
        document.getElementById(`task-${record.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }))
    }

    if (isAssigning) {
      const assignedUser = otherUsers.find(u => u.id === targetUserId)
      const name = assignedUser?.full_name || 'them'
      showToast(`Task added — ${name} notified`)
    } else {
      showToast('Task added')
    }
  }

  async function handleQuickAdd(e) {
    e.preventDefault()
    const raw = quickTitle.trim()
    if (!raw) return
    const p = parseQuickAdd(raw, parseOpts)
    setQuickTitle('')
    await handleAdd({
      title:        p.title || raw,
      dueDate:      p.dueDate || undefined,
      assignUserId: p.assigneeId,
      module:       p.module || undefined,
    })
  }

  async function handleCopyAll() {
    let tasks
    if (isSearching) {
      const words = searchWords(search)
      tasks = allTasks.filter(t => taskMatches(t, words))
    } else if (window.innerWidth < 768) {
      const tabMap = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' }
      tasks = byStatus(tabMap[activeCol])
    } else {
      tasks = [...byStatus('To Do'), ...byStatus('In Progress'), ...byStatus('Done')]
    }
    if (tasks.length === 0) { showToast('No tasks to copy'); return }
    const text = tasks.map((t, i) => `${i + 1}. ${taskCopyText(t)}`).join('\n\n')
    try { await copyToClipboard(text); showToast(`Copied ${tasks.length} task${tasks.length !== 1 ? 's' : ''}`) }
    catch { showToast('Copy failed') }
  }

  function cardPropsOf(task) {
    return {
      flashStatus:    flashMap[task.id] || null,
      isJustAdded:    justAddedId === task.id,
      nudgeNotes:     nudgeTaskId === task.id,
      onStatusChange: handleStatusChange,
      onStarToggle:   handleStarToggle,
      onDelete:       handleDelete,
      onNotesChange:   handleNotesChange,
      onDueDateChange: handleDueDateChange,
      onTitleChange:   handleTitleChange,
      onBodyChange:    handleBodyChange,
      onToast:         showToast,
      onOpenDrawer:    (id) => navigate(`/tasks/${id}`),
    }
  }

  const COLS_DATA = [
    { key: 'todo',        label: 'To Do',      status: 'To Do',       count: todoCnt,       headerCls: 'text-slate-700' },
    { key: 'in_progress', label: 'In Progress', status: 'In Progress', count: inProgressCnt, headerCls: 'text-blue-700'  },
    { key: 'done',        label: 'Done',        status: 'Done',        count: doneCnt,       headerCls: 'text-green-700' },
  ]

  if (loading) {
    return (
      <div className="flex items-center justify-center h-40">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-600 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div>
      {/* ── Keyframes ─────────────────────────────────────────────────────── */}
      <style>{`
        @keyframes taskFlash {
          0%   { opacity: 1; transform: scale(1);    }
          40%  { opacity: 1; transform: scale(1.03); }
          100% { opacity: 0; transform: scale(1);    }
        }
        @keyframes taskFlashIcon {
          0%   { transform: scale(0.3) rotate(-15deg); opacity: 0; }
          60%  { transform: scale(1.25) rotate(5deg);  opacity: 1; }
          100% { transform: scale(1)   rotate(0deg);   opacity: 1; }
        }
        @keyframes taskEnter {
          0%   { opacity: 0; transform: translateY(-8px) scale(0.97); box-shadow: 0 0 0 3px rgba(245,158,11,0.0); }
          30%  { opacity: 1; transform: translateY(0)    scale(1.01); box-shadow: 0 0 0 3px rgba(245,158,11,0.45); }
          100% { opacity: 1; transform: translateY(0)    scale(1);    box-shadow: 0 0 0 0   rgba(245,158,11,0); }
        }
      `}</style>

      {/* ── Sticky header ─────────────────────────────────────────────────── */}
      <div className="sticky top-0 bg-slate-50 z-20">
        <div className="px-4 sm:px-6 pt-4 pb-2">
          {/* Title row */}
          <div className="flex items-center gap-3 mb-0.5">
            <div className="flex-shrink-0">
              <h1 className="text-xl font-bold text-slate-900 leading-none">
                {(() => {
                  const vu = viewingUserId && viewingUserId !== userId ? otherUsers.find(u => u.id === viewingUserId) : null
                  return vu ? `${vu.full_name}'s Tasks` : 'Tasks'
                })()}
              </h1>
              <p className="text-[11px] text-slate-400 hidden md:block mt-0.5">N to add</p>
            </div>

            {/* Desktop add: one control. Type and press Enter for a quick add
                ("Pick up lumber tomorrow #Properties @Tony"), or press + for the full form. */}
            <form onSubmit={handleQuickAdd} className="hidden md:block relative flex-1 max-w-md">
              <div className="flex items-center rounded-full border border-slate-200 bg-white focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/20">
                <input
                  value={quickTitle}
                  onChange={e => setQuickTitle(e.target.value)}
                  placeholder={isAdmin ? 'Add a task: lumber tomorrow #Properties @Tony' : 'Add a task: lumber tomorrow #Properties'}
                  aria-label="Quick add a task"
                  className="flex-1 min-w-0 text-sm bg-transparent pl-4 pr-2 py-1.5 rounded-full focus:outline-none placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  title="New task with more options (N)"
                  aria-label="New task with more options"
                  className="m-0.5 w-7 h-7 flex-shrink-0 bg-slate-900 text-white rounded-full flex items-center justify-center"
                >
                  <Plus size={15} />
                </button>
              </div>
              <QuickAddPreview parsed={quickParsed} className="absolute left-3 top-full mt-1" />
            </form>

            <div className="ml-auto flex items-center gap-1.5 flex-shrink-0">
              {/* Remind — only shown when viewing another user's tasks */}
              {viewingUserId && viewingUserId !== userId && (
                <button
                  onClick={handleRemind}
                  disabled={sendingReminder}
                  title="Send task reminder email"
                  className="flex items-center gap-1.5 h-8 px-3 bg-white border border-slate-200 text-slate-600 text-xs font-medium rounded-full hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 transition-colors"
                >
                  <Mail size={13} />
                  <span className="hidden sm:inline">{sendingReminder ? 'Sending…' : 'Remind'}</span>
                </button>
              )}
              {/* Copy all visible */}
              <button
                onClick={handleCopyAll}
                title="Copy all visible tasks"
                className="w-8 h-8 bg-white border border-slate-200 text-slate-500 rounded-full flex items-center justify-center hover:bg-slate-100 transition-colors"
              >
                <Copy size={15} />
              </button>
              {/* Add */}
              <button
                onClick={() => setShowAdd(true)}
                aria-label="New task"
                className="w-8 h-8 bg-slate-900 text-white rounded-full flex items-center justify-center shadow md:hidden"
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          {/* Admin user-switcher: initial circles, name on hover; agents get a small bot marker */}
          {isAdmin && otherUsers.length > 0 && (
            <div className="flex items-center gap-1.5 mt-2 mb-1 overflow-x-auto scrollbar-hide py-0.5" role="group" aria-label="Whose tasks">
              {[{ id: userId, full_name: myName, isMe: true }, ...otherUsers].map(u => {
                const active = viewingUserId === u.id
                const agent  = !u.isMe && isAgentProfile(u)
                const label  = u.isMe ? `My tasks (${u.full_name})` : `${u.full_name}${agent ? ' (agent)' : ''}`
                return (
                  <button
                    key={u.id}
                    onClick={() => { if (!active) { setAllTasks([]); setViewingUserId(u.id) } }}
                    title={label}
                    aria-label={label}
                    aria-pressed={active}
                    className={`relative flex-none w-8 h-8 rounded-full text-[11px] font-bold flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-slate-900 text-white ring-2 ring-offset-2 ring-slate-900 ring-offset-slate-50'
                        : agent
                          ? 'bg-violet-100 text-violet-700 hover:bg-violet-200'
                          : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                    }`}
                  >
                    {u.isMe ? 'Me' : initials(u.full_name)}
                    {agent && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-violet-600 text-white flex items-center justify-center ring-2 ring-slate-50">
                        <Bot size={9} />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {/* Stats row */}
          <p className="text-sm text-slate-500 mb-3 mt-1">
            {openCount} open
            {overdueCount > 0 && <span className="text-red-500"> · {overdueCount} overdue</span>}
            {overdueOpenTasks.length > 0 && (
              <button
                onClick={openCatchUp}
                className={`ml-2 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-red-200 text-red-600 bg-white hover:border-red-400 hover:bg-red-50 align-middle ${
                  !isSearching && desktopView === 'list' ? 'md:hidden' : ''
                }`}
              >
                Catch up
              </button>
            )}
          </p>

          {/* Filters: Today, then categories as coloured dots with labels */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 mb-3 scrollbar-hide -ml-2">
            <button
              onClick={() => setFilter(f => f === 'today' ? 'All' : 'today')}
              aria-pressed={filter === 'today'}
              className={`flex-none flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-md transition-colors ${
                filter === 'today' ? 'bg-amber-100 text-amber-800' : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <Star size={12} className={filter === 'today' ? 'fill-amber-400 text-amber-500' : 'text-amber-500'} /> Today
            </button>
            <span className="flex-none w-px h-4 bg-slate-200 mx-1" aria-hidden="true" />
            {MODULES.map(m => (
              <button
                key={m}
                onClick={() => setFilter(m)}
                aria-pressed={filter === m}
                className={`flex-none flex items-center gap-1.5 text-xs px-2 py-1 rounded-md transition-colors ${
                  filter === m ? 'bg-slate-200 text-slate-900 font-semibold' : 'text-slate-600 font-medium hover:bg-slate-200/70'
                }`}
              >
                {m !== 'All' && <span className={`w-2 h-2 rounded-full ${MODULE_ACCENT[m] || MODULE_ACCENT['Manual']}`} aria-hidden="true" />}
                {m}
              </button>
            ))}
          </div>

          {/* Search (all widths) + desktop view toggle */}
          <div className="flex items-center gap-2 mb-3">
            <div className="relative flex-1 md:max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); e.currentTarget.blur() } }}
                placeholder="Search all tasks"
                aria-label="Search all tasks"
                enterKeyHint="search"
                className="w-full pl-8 pr-8 py-2 text-base md:text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-300 bg-white [&::-webkit-search-cancel-button]:hidden"
              />
              {search && (
                <button
                  onClick={() => { setSearch(''); searchRef.current?.focus() }}
                  className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1.5"
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <span className="hidden md:inline text-[11px] text-slate-400">/ to search</span>
            {!isSearching && (
              <div className="hidden md:flex ml-auto bg-slate-200/70 rounded-lg p-0.5" role="group" aria-label="Desktop view">
                {[['list', 'List'], ['board', 'Board']].map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => chooseDesktopView(key)}
                    aria-pressed={desktopView === key}
                    className={`text-xs font-medium px-3 py-1 rounded-md transition-colors ${
                      desktopView === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Mobile tab bar */}
          {!isSearching && (
          <div className="flex border-b border-slate-200 md:hidden">
            {TABS.map(tab => {
              const cnt = tab.key === 'todo' ? todoCnt : tab.key === 'in_progress' ? inProgressCnt : doneCnt
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveCol(tab.key)}
                  className={`flex-1 text-xs font-medium pb-2 text-center transition-colors flex items-center justify-center gap-1 ${
                    activeCol === tab.key
                      ? 'text-slate-900 border-b-2 border-slate-900 -mb-px'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {tab.label}
                  {cnt > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                      activeCol === tab.key ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {cnt}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          )}
        </div>
      </div>

      {/* ── Error ─────────────────────────────────────────────────────────── */}
      {error && (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-center px-4">
          <span className="text-3xl">⚠️</span>
          <p className="text-sm font-semibold text-red-500">Could not load tasks</p>
          <p className="text-xs text-slate-400 max-w-xs">{error}</p>
          <button onClick={loadTasks} className="mt-2 text-xs font-bold px-4 py-2 rounded-full bg-slate-900 text-white">Retry</button>
        </div>
      )}

      {!error && (
        <WorkstreamNames.Provider value={wsNames}>
          {!isSearching && filter === 'All' && questionItems.length > 0 && (
            <div className={`px-3 md:px-6 pt-3 max-w-6xl mx-auto ${activeCol === 'todo' ? '' : 'hidden md:block'}`}>
              <TaskQuestions items={questionItems} onAnswer={handleAnswerQuestion} />
            </div>
          )}
          {/* ── Mobile: single-column tabbed ──────────────────────────────── */}
          {isSearching && (
            <div className="px-3 md:px-6 pt-3 pb-24 md:pb-8">
              <SearchResults tasks={allTasks} query={search} cardPropsOf={cardPropsOf} />
            </div>
          )}

          {!isSearching && (
          <div className="md:hidden px-3 pt-3 pb-24">
            {(() => {
              const tabMap = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' }
              const status = tabMap[activeCol]
              const tasks  = byStatus(status)
              if (activeCol === 'done') {
                return tasks.length === 0
                  ? <ColEmpty colKey="done" onAdd={() => setShowAdd(true)} />
                  : <DoneBuckets tasks={tasks} doneBuckets={doneBuckets} toggleBucket={toggleBucket} cardPropsOf={cardPropsOf} />
              }
              return tasks.length === 0
                ? <ColEmpty colKey={activeCol} onAdd={() => setShowAdd(true)} />
                : filter === 'All'
                  ? <ModuleGroups tasks={tasks} collapsedGroups={moduleGroups} onToggleGroup={toggleModuleGroup} cardPropsOf={cardPropsOf} />
                  : tasks.map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)
            })()}
          </div>

          )}

          {/* ── Desktop: list view ────────────────────────────────────────── */}
          {!isSearching && desktopView === 'list' && (
            <div className="hidden md:block px-6 py-5">
              <ListView
                openTasks={[...byStatus('To Do'), ...byStatus('In Progress')]}
                doneTasks={byStatus('Done')}
                showDone={showDoneList}
                onToggleDone={() => setShowDoneList(v => !v)}
                doneBuckets={doneBuckets}
                toggleBucket={toggleBucket}
                cardPropsOf={cardPropsOf}
                onOpen={(id) => navigate(`/tasks/${id}`)}
                onStatusChange={handleStatusChange}
                onStarToggle={handleStarToggle}
                onAdd={() => setShowAdd(true)}
                onCatchUp={openCatchUp}
              />
            </div>
          )}

          {/* ── Desktop: three-column kanban ──────────────────────────────── */}
          {!isSearching && desktopView === 'board' && (
          <div className="hidden md:grid md:grid-cols-3 md:gap-5 px-6 py-5 max-w-6xl mx-auto">
            {COLS_DATA.map(col => (
              <div key={col.key} className="flex flex-col min-w-0">
                <div className="flex items-center gap-2 mb-3">
                  <h2 className={`text-sm font-bold ${col.headerCls}`}>{col.label}</h2>
                  {col.count > 0 && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                      {col.count}
                    </span>
                  )}
                </div>
                {col.key === 'done'
                  ? byStatus('Done').length === 0
                    ? <ColEmpty colKey="done" onAdd={() => setShowAdd(true)} />
                    : <DoneBuckets tasks={byStatus('Done')} doneBuckets={doneBuckets} toggleBucket={toggleBucket} cardPropsOf={cardPropsOf} />
                  : byStatus(col.status).length === 0
                    ? <ColEmpty colKey={col.key} onAdd={() => setShowAdd(true)} />
                    : filter === 'All'
                      ? <ModuleGroups tasks={byStatus(col.status)} collapsedGroups={moduleGroups} onToggleGroup={toggleModuleGroup} cardPropsOf={cardPropsOf} />
                      : byStatus(col.status).map(task => <TaskCard key={task.id} task={task} {...cardPropsOf(task)} />)
                }
              </div>
            ))}
          </div>
          )}
        </WorkstreamNames.Provider>
      )}

      {showAdd && (
        <AddTaskDialog
          onClose={() => setShowAdd(false)}
          onAdd={handleAdd}
          otherUsers={isAdmin ? otherUsers : []}
          parseOpts={parseOpts}
        />
      )}
      {catchUpIds && (
        <TaskCatchUp
          queueIds={catchUpIds}
          tasksById={tasksById}
          onAction={handleCatchUpAction}
          onMoveAllToday={handleMoveAllToday}
          onClose={() => setCatchUpIds(null)}
        />
      )}
      {toast && <Toast key={toast.id} toast={toast} onDone={clearToast} />}
      {drawerTask && (
        <TaskDrawer
          task={drawerTask}
          onClose={() => navigate('/tasks')}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onToast={showToast}
          onOpenFull={() => navigate(`/tasks/${drawerTask.id}/full`)}
          currentUserId={userId}
          assignees={assignees}
          onReassign={handleReassign}
        />
      )}
    </div>
  )
}
