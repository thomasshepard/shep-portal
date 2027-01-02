import { useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, X, Network, Upload } from 'lucide-react'
import toast from 'react-hot-toast'
import LoadingSpinner from '../components/LoadingSpinner'
import { useAccessLog } from '../hooks/useAccessLog'
import { listEntries, saveEntry, deleteEntry } from '../lib/architecture'
import { isMissingTable, sortEntries, validateEntry, svgDataUrl, fmtEntryDate, MAX_SVG_CHARS } from '../lib/architectureFormat'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const blank = () => ({ id: null, title: '', entry_date: today(), notes: '', diagram_svg: '' })

function EntryForm({ initial, onClose, onSaved }) {
  const [f, setF] = useState(initial)
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const url = svgDataUrl(f.diagram_svg)

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_SVG_CHARS) return toast.error('Diagram is too large')
    set('diagram_svg', await file.text())
  }

  async function submit(e) {
    e.preventDefault()
    const msg = validateEntry(f)
    if (msg) return toast.error(msg)
    setSaving(true)
    try {
      await saveEntry(f)
      toast.success('Saved')
      onSaved()
    } catch (err) {
      toast.error(err.message || 'Save failed')
      setSaving(false)
    }
  }

  const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm'
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()}
        className="bg-white w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{f.id ? 'Edit entry' : 'New entry'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2"><X size={18} /></button>
        </div>
        <label className="block text-sm font-medium">Title
          <input className={`${input} mt-1`} value={f.title} onChange={e => set('title', e.target.value)} />
        </label>
        <label className="block text-sm font-medium">Date
          <input type="date" className={`${input} mt-1`} value={f.entry_date} onChange={e => set('entry_date', e.target.value)} />
        </label>
        <label className="block text-sm font-medium">Notes
          <textarea rows={6} className={`${input} mt-1`} value={f.notes} onChange={e => set('notes', e.target.value)} />
        </label>
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm font-medium">Diagram (SVG)</span>
            <label className="text-sm text-blue-700 cursor-pointer inline-flex items-center gap-1">
              <Upload size={14} /> Upload .svg
              <input type="file" accept=".svg,image/svg+xml" className="hidden" onChange={onFile} />
            </label>
          </div>
          <textarea rows={5} className={`${input} font-mono text-xs`} placeholder="<svg ...>...</svg>"
            value={f.diagram_svg} onChange={e => set('diagram_svg', e.target.value)} />
          {url && <img src={url} alt="Diagram preview" className="mt-2 w-full max-h-64 object-contain border rounded-lg bg-white" />}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-blue-600 text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}

function EntryCard({ e, onEdit, onDelete }) {
  const [open, setOpen] = useState(false)
  const url = svgDataUrl(e.diagram_svg)
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-start justify-between gap-2">
        <button className="text-left min-w-0 flex-1" onClick={() => setOpen(o => !o)}>
          <div className="font-semibold break-words">{e.title}</div>
          <div className="text-xs text-gray-500">{fmtEntryDate(e.entry_date)}</div>
        </button>
        <div className="flex shrink-0">
          <button onClick={() => onEdit(e)} aria-label="Edit" className="p-2 text-gray-600"><Pencil size={16} /></button>
          <button onClick={() => onDelete(e)} aria-label="Delete" className="p-2 text-red-600"><Trash2 size={16} /></button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          {e.notes && <p className="text-sm whitespace-pre-wrap break-words">{e.notes}</p>}
          {url && <img src={url} alt={`${e.title} diagram`} className="w-full border rounded-lg bg-white" />}
          {!e.notes && !url && <p className="text-sm text-gray-500">No notes or diagram.</p>}
        </div>
      )}
    </div>
  )
}

export default function Architecture() {
  const { log } = useAccessLog()
  const [entries, setEntries] = useState(null)
  const [notSetUp, setNotSetUp] = useState(false)
  const [editing, setEditing] = useState(null)

  function loadFailed(err) {
    if (isMissingTable(err)) setNotSetUp(true)
    else toast.error(err.message || 'Could not load entries')
    setEntries([])
  }
  async function load() {
    try { setEntries(sortEntries(await listEntries())) }
    catch (err) { loadFailed(err) }
  }
  useEffect(() => {
    log('view', '/architecture')
    listEntries().then(d => setEntries(sortEntries(d)), loadFailed)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function remove(e) {
    if (!window.confirm(`Delete "${e.title}"? This cannot be undone.`)) return
    try { await deleteEntry(e.id); toast.success('Deleted'); load() }
    catch (err) { toast.error(err.message || 'Delete failed') }
  }

  if (entries === null) return <LoadingSpinner />
  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold inline-flex items-center gap-2"><Network size={20} /> Architecture</h1>
        {!notSetUp && <button onClick={() => setEditing(blank())}
          className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-lg bg-blue-600 text-white">
          <Plus size={16} /> Add
        </button>}
      </div>
      {notSetUp && (
        <p className="text-sm text-gray-700 break-words">
          This page is not set up yet. Run <code>supabase/migrations/20261228160000_architecture_entries.sql</code> once
          in the Supabase SQL editor, then reload.
        </p>
      )}
      {!notSetUp && entries.length === 0 && <p className="text-sm text-gray-500">No entries yet.</p>}
      {entries.map(e => <EntryCard key={e.id} e={e} onEdit={setEditing} onDelete={remove} />)}
      {editing && <EntryForm initial={editing} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}
