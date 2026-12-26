import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { Star, Trash2, ExternalLink, Copy, Check, Maximize2, MoreHorizontal, X, Pencil, ChevronRight } from 'lucide-react'
import { FIELDS } from '../lib/tasks'
import { resolveActionUrl } from '../lib/actionUrl'
import { FIELD_CLS } from '../lib/fieldStyles'
import { friendlyDate, localYmd, addDaysYmd, daysUntil } from '../lib/taskDates'
import { parseChecklist, hasChecklist, toggleChecklistLine, checklistProgress, isAgentProfile } from '../lib/taskText'
import TaskComments from './TaskComments'

const safeStr = (v) => (v == null ? '' : String(v))

const STATUS_CONFIG = {
  'To Do':       { active: 'bg-slate-800 text-white border-slate-800' },
  'In Progress': { active: 'bg-blue-600 text-white border-blue-600' },
  'Done':        { active: 'bg-green-600 text-white border-green-600' },
}

const MODULE_PILL = {
  'Happy Cuts': 'bg-emerald-100 text-emerald-700',
  'Properties': 'bg-blue-100 text-blue-700',
  'LLC':        'bg-violet-100 text-violet-700',
  'Backlog':    'bg-cyan-100 text-cyan-700',
  'Manual':     'bg-slate-100 text-slate-600',
}

async function copyToClipboard(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const ta = document.createElement('textarea')
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
  document.body.appendChild(ta); ta.focus(); ta.select()
  document.execCommand('copy')
  document.body.removeChild(ta)
}

/**
 * Renders a task's full detail — used inside TaskDrawer (variant='drawer')
 * and TaskDetail page (variant='page').
 *
 * Props:
 *   task      — Airtable task record
 *   onUpdate  — async (recordId, fields) => void
 *   onDelete  — async (task) => void
 *   onClose   — () => void
 *   onToast   — (msg) => void
 *   variant   — 'drawer' | 'page'
 *   onOpenFull — () => void  (drawer variant only — navigates to /tasks/:id/full)
 *   currentUserId — string
 *   assignees  — [{ id, full_name, email }] people this user may hand the task to (admins only;
 *                omit or pass [] to hide the Assignee picker)
 *   onReassign — (task, newUserId) => void
 */
export default function TaskDetailView({
  task, onUpdate, onDelete, onClose, onToast,
  variant = 'drawer', onOpenFull, currentUserId,
  assignees = [], onReassign,
}) {
  const [localTitle,  setLocalTitle]  = useState(safeStr(task.fields[FIELDS.TITLE]))
  const [localBody,   setLocalBody]   = useState(safeStr(task.fields[FIELDS.BODY]))
  const [localNotes,  setLocalNotes]  = useState(safeStr(task.fields[FIELDS.NOTES]))
  const [localDue,    setLocalDue]    = useState(safeStr(task.fields[FIELDS.DUE_DATE]))
  const [savingTitle, setSavingTitle] = useState(false)
  const [savingBody,  setSavingBody]  = useState(false)
  const [savingNotes, setSavingNotes] = useState(false)
  const [copied,      setCopied]      = useState(false)
  const [linkCopied,  setLinkCopied]  = useState(false)
  const [menuOpen,    setMenuOpen]    = useState(false)
  const [editingBody, setEditingBody] = useState(false)
  const [notesOpen,   setNotesOpen]   = useState(false)
  const menuRef  = useRef(null)
  const titleRef = useRef(null)

  // Title wraps: grow the textarea to fit (CSS caps it at about three lines)
  useLayoutEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [localTitle])

  // Close the ⋯ menu on an outside click
  useEffect(() => {
    if (!menuOpen) return
    function onDown(e) { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [menuOpen])

  const status    = safeStr(task.fields[FIELDS.STATUS])
  const module    = safeStr(task.fields[FIELDS.MODULE]) || 'Manual'
  const isDone    = status === 'Done'
  const isStarred = task.fields[FIELDS.TODAY] === true
  const actionLink = resolveActionUrl(task.fields[FIELDS.ACTION_URL], import.meta.env.BASE_URL)
  const modulePillCls = MODULE_PILL[module] || MODULE_PILL['Manual']
  const showChecklist = !editingBody && hasChecklist(localBody)
  const progress      = checklistProgress(localBody)
  const notesVisible  = notesOpen || localNotes.trim() !== ''

  // Sync local state when task prop changes
  useEffect(() => {
    setLocalTitle(safeStr(task.fields[FIELDS.TITLE]))
    setLocalBody(safeStr(task.fields[FIELDS.BODY]))
    setLocalNotes(safeStr(task.fields[FIELDS.NOTES]))
    setLocalDue(safeStr(task.fields[FIELDS.DUE_DATE]))
    setEditingBody(false)
    setNotesOpen(false)
  }, [task.id]) // eslint-disable-line

  async function saveTitle() {
    const trimmed = localTitle.trim()
    if (!trimmed || trimmed === safeStr(task.fields[FIELDS.TITLE])) return
    setSavingTitle(true)
    await onUpdate(task.id, { [FIELDS.TITLE]: trimmed })
    setSavingTitle(false)
  }

  async function saveBody() {
    if (localBody === safeStr(task.fields[FIELDS.BODY])) return
    setSavingBody(true)
    await onUpdate(task.id, { [FIELDS.BODY]: localBody })
    setSavingBody(false)
  }

  async function saveNotes() {
    if (localNotes === safeStr(task.fields[FIELDS.NOTES])) return
    setSavingNotes(true)
    await onUpdate(task.id, { [FIELDS.NOTES]: localNotes })
    setSavingNotes(false)
  }

  // Ticking a checklist box rewrites that one line of Description (never Notes)
  function handleToggleCheck(line) {
    const next = toggleChecklistLine(localBody, line)
    if (next === localBody) return
    setLocalBody(next)
    onUpdate(task.id, { [FIELDS.BODY]: next })
  }

  function handleDuePreset(days) {
    const val = addDaysYmd(localYmd(), days)
    setLocalDue(val)
    onUpdate(task.id, { [FIELDS.DUE_DATE]: val })
  }

  function handleDueChange(val) {
    setLocalDue(val)
    onUpdate(task.id, { [FIELDS.DUE_DATE]: val || null })
  }

  function handleStatusChange(newStatus) {
    if (newStatus === status) return
    const today  = new Date().toISOString().slice(0, 10)
    const fields = { [FIELDS.STATUS]: newStatus }
    if (newStatus === 'Done') fields[FIELDS.COMPLETED_AT] = today
    else                      fields[FIELDS.COMPLETED_AT] = null
    onUpdate(task.id, fields)
  }

  function handleStarToggle() {
    onUpdate(task.id, { [FIELDS.TODAY]: !isStarred })
  }

  async function handleCopyContent() {
    const text = [
      safeStr(task.fields[FIELDS.TITLE]),
      `Status: ${status}  Due: ${localDue || 'none'}`,
      localBody  || null,
      localNotes ? `Notes: ${localNotes}` : null,
    ].filter(Boolean).join('\n')
    try {
      await copyToClipboard(text)
      setCopied(true); setTimeout(() => setCopied(false), 1200)
      onToast('Copied to clipboard')
    } catch { onToast('Copy failed') }
  }

  async function handleCopyLink() {
    const url = `https://thomasshepard.github.io/shep-portal/#/tasks/${task.id}`
    try {
      await copyToClipboard(url)
      setLinkCopied(true); setTimeout(() => setLinkCopied(false), 1200)
      onToast('Link copied')
    } catch { onToast('Copy failed') }
  }

  return (
    <div className="flex flex-col h-full">
      {/* ── Header: quiet icon strip, then the title (wraps to about three lines) ── */}
      <div className="px-5 pt-3 pb-3 border-b border-slate-100">
        <div className="flex items-center justify-end gap-0.5 -mr-1.5 mb-1 text-slate-300">
          {/* Copy content */}
          <button
            onClick={handleCopyContent}
            title="Copy task content"
            className="p-1.5 rounded-md text-slate-300 hover:text-slate-500 hover:bg-slate-50"
            style={{ minWidth: 32, minHeight: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {copied ? <Check size={13} className="text-green-500" /> : <Copy size={13} />}
          </button>
          {/* Copy link */}
          <button
            onClick={handleCopyLink}
            title="Copy link to this task"
            className="p-1.5 rounded-md text-slate-300 hover:text-slate-500 hover:bg-slate-50"
            style={{ minWidth: 32, minHeight: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {linkCopied
              ? <Check size={13} className="text-green-500" />
              : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            }
          </button>
          {/* Star */}
          <button
            onClick={handleStarToggle}
            title={isStarred ? 'Unstar' : 'Star for Today'}
            className="p-1.5"
            style={{ minWidth: 32, minHeight: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Star size={14} className={isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-amber-300'} />
          </button>
          {/* Open full page (drawer variant, desktop only) */}
          {variant === 'drawer' && onOpenFull && (
            <button
              onClick={onOpenFull}
              title="Open full page"
              className="p-1.5 rounded-md text-slate-300 hover:text-slate-500 hover:bg-slate-50 hidden md:flex items-center justify-center"
              style={{ minWidth: 32, minHeight: 32 }}
            >
              <Maximize2 size={13} />
            </button>
          )}
          {/* More menu (Delete lives here, away from everyday taps) */}
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen(v => !v)}
              title="More"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              style={{ minWidth: 32, minHeight: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <MoreHorizontal size={15} />
            </button>
            {menuOpen && (
              <div role="menu" className="absolute right-0 top-full mt-1 z-10 w-40 bg-white border border-slate-200 rounded-lg shadow-lg py-1">
                <button
                  role="menuitem"
                  onClick={() => { setMenuOpen(false); onDelete(task) }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 text-left"
                >
                  <Trash2 size={14} /> Delete task
                </button>
              </div>
            )}
          </div>
          {/* Close */}
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 ml-1"
            style={{ minWidth: 32, minHeight: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>
        <textarea
          ref={titleRef}
          rows={1}
          value={localTitle}
          onChange={e => setLocalTitle(e.target.value.replace(/\n/g, ' '))}
          onBlur={saveTitle}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur() } }}
          className={`block w-full resize-none overflow-y-auto max-h-[5.25rem] text-lg leading-7 font-bold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-slate-400 focus:outline-none transition-colors ${isDone ? 'line-through text-slate-400' : ''}`}
          aria-label="Task title"
        />
        {savingTitle && <p className="text-[10px] text-slate-400 mt-0.5">Saving…</p>}
      </div>

      {/* ── Scrollable body ────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">

        {/* Meta strip */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${modulePillCls}`}>{module}</span>
          {actionLink && (
            <a
              href={actionLink.href}
              {...(actionLink.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="text-xs text-slate-500 flex items-center gap-0.5 hover:text-slate-700"
            >
              Open {actionLink.external && <ExternalLink size={10} />}
            </a>
          )}
        </div>

        {/* Assignee (admins only) */}
        {assignees.length > 0 && onReassign && (
          <div>
            <label htmlFor={`assignee-${task.id}`} className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5 block">Assignee</label>
            <select
              id={`assignee-${task.id}`}
              value={safeStr(task.fields[FIELDS.USER_ID])}
              onChange={e => onReassign(task, e.target.value)}
              className={`w-full text-sm px-2 py-1.5 ${FIELD_CLS}`}
            >
              {!assignees.some(a => a.id === safeStr(task.fields[FIELDS.USER_ID])) && (
                <option value={safeStr(task.fields[FIELDS.USER_ID])}>Unknown user</option>
              )}
              {assignees.map(a => (
                <option key={a.id} value={a.id}>
                  {a.id === currentUserId ? `${a.full_name || 'Me'} (me)` : `${a.full_name || 'User'}${isAgentProfile(a) ? ' (agent)' : ''}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Status pills */}
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Status</p>
          <div className="flex gap-1.5 flex-wrap">
            {Object.keys(STATUS_CONFIG).map(s => {
              const active = s === status
              return (
                <button
                  key={s}
                  onClick={() => handleStatusChange(s)}
                  className={`text-xs font-semibold px-3 py-1 rounded-full border transition-colors ${
                    active
                      ? STATUS_CONFIG[s].active
                      : 'bg-white text-slate-400 border-slate-200 hover:border-slate-400 hover:text-slate-600'
                  }`}
                >
                  {s}
                </button>
              )
            })}
          </div>
        </div>

        {/* Due date */}
        {!isDone && (
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5 flex items-baseline gap-2">
              Due Date
              {localDue && (() => {
                const diff = daysUntil(localDue, localYmd())
                return (
                  <span className={`normal-case tracking-normal text-xs font-medium ${diff < 0 ? 'text-red-600' : 'text-slate-700'}`}>
                    {friendlyDate(localDue, localYmd())}
                    {diff === 0 ? ' · today' : diff === 1 ? ' · tomorrow' : diff < 0 ? ` · ${-diff}d late` : ''}
                  </span>
                )
              })()}
            </p>
            <div className="flex gap-1.5 mb-1.5">
              {[['Today', 0], ['Tomorrow', 1], ['Next week', 7]].map(([label, days]) => {
                const val = addDaysYmd(localYmd(), days)
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => handleDuePreset(days)}
                    className={`flex-1 text-xs font-medium px-2 py-1 rounded-lg border transition-colors ${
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
                className={`flex-1 text-sm px-2 py-1.5 ${FIELD_CLS}`}
              />
              {localDue && (
                <button
                  type="button"
                  onClick={() => handleDueChange('')}
                  className="text-xs text-slate-400 hover:text-red-500 px-2 py-1 rounded border border-slate-200 hover:border-red-300 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {/* Description: the main writing area. Lines starting "- [ ]" show as tick boxes. */}
        <div>
          <div className="flex items-center gap-2 mb-1">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Description</p>
            {showChecklist && (
              <>
                <span className="text-[11px] font-medium text-slate-400 tabular-nums">{progress.done}/{progress.total}</span>
                <button
                  type="button"
                  onClick={() => setEditingBody(true)}
                  className="ml-auto flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-600"
                >
                  <Pencil size={11} /> Edit
                </button>
              </>
            )}
          </div>
          {showChecklist ? (
            <div className="text-sm text-slate-700 space-y-0.5 rounded-lg border border-transparent">
              {parseChecklist(localBody).map(l => l.kind === 'check' ? (
                <label key={l.line} className="flex items-start gap-2 py-0.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={l.checked}
                    onChange={() => handleToggleCheck(l.line)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-green-600 cursor-pointer flex-shrink-0"
                  />
                  <span className={l.checked ? 'line-through text-slate-400' : ''}>{l.text || '\u00a0'}</span>
                </label>
              ) : (
                <p
                  key={l.line}
                  onClick={() => setEditingBody(true)}
                  className="whitespace-pre-wrap break-words cursor-text min-h-[1.25rem]"
                >
                  {l.text}
                </p>
              ))}
            </div>
          ) : (
            <textarea
              value={localBody}
              onChange={e => setLocalBody(e.target.value)}
              onBlur={() => { saveBody(); setEditingBody(false) }}
              autoFocus={editingBody}
              rows={editingBody ? Math.min(12, Math.max(4, localBody.split('\n').length + 1)) : 4}
              placeholder="Add description… (start a line with - [ ] for a checklist)"
              className={`w-full text-sm px-3 py-2 resize-y ${FIELD_CLS}`}
            />
          )}
          {savingBody && <p className="text-[10px] text-slate-400 mt-0.5">Saving…</p>}
        </div>

        {/* Notes and updates: smaller, folded away when empty. Hermes writes its results here,
            so this view never merges or clears it; only your own typing saves. */}
        <div>
          {notesVisible ? (
            <>
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-1">Notes and updates</p>
              <textarea
                value={localNotes}
                onChange={e => setLocalNotes(e.target.value)}
                onBlur={saveNotes}
                autoFocus={notesOpen && !safeStr(task.fields[FIELDS.NOTES])}
                rows={3}
                placeholder="Add a note or update…"
                className={`w-full text-xs px-2.5 py-1.5 resize-y ${FIELD_CLS}`}
              />
              {savingNotes && <p className="text-[10px] text-slate-400 mt-0.5">Saving…</p>}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setNotesOpen(true)}
              className="flex items-center gap-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wide hover:text-slate-600"
            >
              <ChevronRight size={12} /> Notes and updates
            </button>
          )}
        </div>

        {/* Comments */}
        <TaskComments taskId={task.id} taskAssigneeId={safeStr(task.fields[FIELDS.USER_ID])} currentUserId={currentUserId} taskTitle={localTitle} onToast={onToast} />

      </div>

      {/* ── Footer (full-page view only; the drawer closes with ×, Esc or a click outside) ── */}
      {variant === 'page' && (
        <div className="border-t border-slate-100 px-5 py-3">
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-700">
            ← All tasks
          </button>
        </div>
      )}
    </div>
  )
}
