import { useEffect, useState, useCallback } from 'react'
import toast from 'react-hot-toast'
import { ExternalLink } from 'lucide-react'
import { fetchWalkthroughs, markReviewed, linkToProperty } from '../lib/walkthroughs'
import { fmtCurrency } from '../lib/airtable'

function Block({ title, children }) {
  return (
    <div>
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{title}</p>
      {children}
    </div>
  )
}

function Card({ w, properties, onChanged }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState('')

  const run = async fn => {
    setBusy(true)
    try { await fn(); onChanged() } catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); toast.success('Copied') } catch { toast.error('Could not copy') }
  }

  return (
    <div className="border border-gray-100 rounded-lg p-4">
      <button className="w-full flex items-center justify-between gap-3 text-left" onClick={() => setOpen(o => !o)}>
        <span className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-gray-900">{w.name}</span>
          <span className={`px-2 py-0.5 rounded-full text-xs ${w.isDeal ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>{w.type || 'Walkthrough'}</span>
          <span className={`px-2 py-0.5 rounded-full text-xs ${w.status === 'Reviewed' ? 'bg-green-100 text-green-700' : w.status === 'Failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>{w.status}</span>
          {w.repairRange && <span className="text-xs text-gray-500">{fmtCurrency(w.repairRange.low)} to {fmtCurrency(w.repairRange.high)}</span>}
        </span>
        <span className="text-xs text-gray-400">{open ? 'Hide' : 'Show'}</span>
      </button>

      {open && (
        <div className="mt-4 space-y-4 text-sm">
          <p className="text-xs text-gray-400">Draft from your video. Nothing has been posted or sent anywhere.</p>
          {w.error && <p className="text-red-700 bg-red-50 rounded-lg p-3 whitespace-pre-wrap">{w.error}</p>}
          {w.summary && <Block title="Summary"><p className="text-gray-800 whitespace-pre-wrap">{w.summary}</p></Block>}
          {w.repairList && (
            <Block title="Repair list">
              <pre className="text-gray-800 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap font-sans">{w.repairList}</pre>
              <button onClick={() => copy(w.repairList)} className="mt-1 text-xs text-blue-600 hover:underline">Copy</button>
            </Block>
          )}
          {w.punchList && (
            <Block title="Handyman punch list">
              <pre className="text-gray-800 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap font-sans">{w.punchList}</pre>
              <button onClick={() => copy(w.punchList)} className="mt-1 text-xs text-blue-600 hover:underline">Copy</button>
            </Block>
          )}
          {w.listingDraft && (
            <Block title="Listing draft (not posted)">
              <pre className="text-gray-800 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap font-sans">{w.listingDraft}</pre>
              <button onClick={() => copy(w.listingDraft)} className="mt-1 text-xs text-blue-600 hover:underline">Copy</button>
            </Block>
          )}
          {w.showingSlots.length > 0 && (
            <Block title="Suggested showing slots">
              <ul className="list-disc ml-5 text-gray-800">{w.showingSlots.map(s => <li key={s}>{s}</li>)}</ul>
              <p className="text-xs text-gray-400 mt-1">Suggestions only; your calendar was not checked.</p>
            </Block>
          )}
          {w.frameLinks.length > 0 && (
            <Block title="Photo frames (private Drive links)">
              <ul className="space-y-1 text-gray-700">
                {w.frameLinks.map((l, i) => <li key={i} className="break-all">{l}</li>)}
              </ul>
            </Block>
          )}

          <div className="flex items-center gap-3 flex-wrap">
            {w.videoLink && <a href={w.videoLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">Video <ExternalLink size={12} /></a>}
            {w.folderLink && <a href={w.folderLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">Folder <ExternalLink size={12} /></a>}
            {w.status === 'Needs review' && (
              <button disabled={busy} onClick={() => run(() => markReviewed(w.id))}
                className="bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50">
                Mark reviewed
              </button>
            )}
          </div>

          {properties && w.propertyIds.length === 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-gray-600">Heard "{w.addressHeard}". Link to:</span>
              <select value={pick} onChange={e => setPick(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1 text-sm">
                <option value="">Choose property</option>
                {properties.map(p => <option key={p.id} value={p.id}>{p.fields?.Address || p.id}</option>)}
              </select>
              <button disabled={!pick || busy} onClick={() => run(() => linkToProperty(w.id, pick))}
                className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
                Link
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// propertyId: show walkthroughs for that property. 'unmatched': ones waiting for a property
// (pass `properties` so they can be linked). Renders nothing when there are none.
export default function WalkthroughsPanel({ propertyId, properties }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    let live = true
    fetchWalkthroughs(propertyId)
      .then(r => { if (live) { setList(r); setError(null) } })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [propertyId, tick])

  if (error) return <p className="text-xs text-gray-400">Walkthroughs unavailable: {error}</p>
  if (!list?.length) return null

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-1">
        {propertyId === 'unmatched' ? 'Walkthroughs waiting for a property' : 'Walkthroughs'} <span className="text-gray-400 font-normal normal-case">({list.length})</span>
      </h2>
      <p className="text-xs text-gray-400 mb-4">From your video walkthroughs. Drafts for you to review.</p>
      <div className="space-y-3">
        {list.map(w => <Card key={w.id} w={w} properties={propertyId === 'unmatched' ? properties : null} onChanged={reload} />)}
      </div>
    </div>
  )
}
