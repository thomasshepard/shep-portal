// Admin-only: one tile per Stuff2Sold consignor with their private price review
// link (copy and send), and how many of their items they have approved.
// Links are signed server-side by the stuff2sold-prices function (action "links");
// no secret or Airtable token reaches the browser.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, CheckCircle2, Copy, RefreshCw, Link2 } from 'lucide-react'
import { supabase } from '../lib/supabase'

const SITE = 'https://thomasshepard.github.io/shep-portal/'
const linkUrl = (token) => `${SITE}#/s2s-prices/${token}`

async function fetchLinks() {
  const { data, error } = await supabase.functions.invoke('stuff2sold-prices', { body: { action: 'links' } })
  if (error) {
    let msg = ''
    try { msg = (await error.context?.json?.())?.error } catch { /* ignore */ }
    throw new Error(msg || error.message || 'Could not load review links')
  }
  if (data?.error) throw new Error(data.error)
  return data.consignors || []
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  }
}

function Tile({ c }) {
  const url = linkUrl(c.link)
  const done = c.total > 0 && c.approved >= c.total
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (await copyText(url)) {
      setCopied(true)
      toast.success(`Link for ${c.name} copied`)
      setTimeout(() => setCopied(false), 2000)
    } else {
      toast.error('Could not copy. Select the link and copy it by hand.')
    }
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 truncate">{c.name}</p>
          <p className="text-xs text-slate-500">{c.total} item{c.total === 1 ? '' : 's'} up for review</p>
        </div>
        <div className={`flex items-center gap-1.5 shrink-0 ${c.approved > 0 ? 'text-green-600' : 'text-slate-400'}`} title="Items approved / total">
          <CheckCircle2 size={22} />
          <span className="text-lg font-semibold tabular-nums">{c.approved}/{c.total}</span>
        </div>
      </div>

      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full ${done ? 'bg-green-600' : 'bg-green-500'}`} style={{ width: `${c.total ? Math.round((c.approved / c.total) * 100) : 0}%` }} />
      </div>

      {c.waiting > 0 && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
          {c.waiting} change request{c.waiting === 1 ? '' : 's'} waiting for you
        </p>
      )}

      <input
        readOnly value={url} onFocus={(e) => e.target.select()} aria-label={`Review link for ${c.name}`}
        className="w-full text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2 py-2"
      />
      <div className="flex gap-2">
        <button
          type="button" onClick={copy}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-sm font-medium text-white ${copied ? 'bg-green-600' : 'bg-blue-600'}`}
        >
          {copied ? <CheckCircle2 size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy link'}
        </button>
        <a
          href={url} target="_blank" rel="noreferrer"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-700"
        >
          <Link2 size={16} /> Open
        </a>
      </div>
    </div>
  )
}

export default function Stuff2SoldLinks() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setRows(await fetchLinks())
    } catch (e) {
      setError(e.message || 'Could not load review links')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-2">
          <Link to="/stuff2sold" className="text-slate-500 p-1 -ml-1" aria-label="Back to Stuff2Sold"><ArrowLeft size={20} /></Link>
          <h1 className="text-xl font-semibold text-slate-900">Review links</h1>
        </div>
        <button
          type="button" onClick={load} disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>
      <p className="text-sm text-slate-500 mb-4">
        Each client's private price page. Copy a link and send it yourself. Nothing is sent from here.
      </p>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-4">{error}</div>}

      {loading && !rows.length ? (
        <p className="text-slate-500 text-sm">Loading…</p>
      ) : !rows.length && !error ? (
        <p className="text-slate-500 text-sm">No consignors with open items.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((c) => <Tile key={c.id} c={c} />)}
        </div>
      )}
    </div>
  )
}
