// Private, no-login price approval page for a Stuff2Sold consignor. Opened from
// a link Thomas sends (#/s2s-prices/<link>). The link is the only credential;
// everything goes through the stuff2sold-prices edge function, which only
// returns this person's items and only saves their answers.
import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import PhotoViewer from '../components/PhotoViewer'

const money = (n) => '$' + Math.round(n).toLocaleString('en-US')
const lowText = (n) => (n == null ? 'Not set' : n > 0 ? money(n) : 'Free')

async function call(body) {
  const { data, error } = await supabase.functions.invoke('stuff2sold-prices', { body })
  if (error) {
    let msg = ''
    try { msg = (await error.context?.json?.())?.error } catch { /* ignore */ }
    throw new Error(msg || 'Something went wrong. Try again in a minute.')
  }
  return data
}

function Item({ it, i, a, set, ticked, saving, tick }) {
  const open = a.edit
  // `photo` alone is what the older function returns.
  const photos = it.photos ?? (it.photo ? [{ thumb: it.photo, full: it.photo }] : [])
  const [viewing, setViewing] = useState(null)
  const [more, setMore] = useState(false)
  return (
    <li className={`grid grid-cols-[96px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-3.5 py-5 border-t border-slate-200 ${ticked ? 'bg-emerald-50/40' : ''}`}>
      {photos.length ? (
        <button type="button" onClick={() => setViewing(0)} aria-label={`Open photos of ${it.title}`} className="self-start">
          <img src={photos[0].thumb} alt={it.title} loading="lazy" className="w-24 h-32 sm:w-[120px] sm:h-[150px] object-cover rounded-xl bg-slate-100" />
        </button>
      ) : (
        <div className="w-24 h-32 sm:w-[120px] sm:h-[150px] rounded-xl border-2 border-dashed border-slate-200 flex items-center justify-center text-center text-xs text-slate-500 p-2">Photo coming</div>
      )}
      <div className="min-w-0">
        <h2 className="text-lg leading-tight font-semibold text-slate-900">
          <span className="font-extrabold text-[#e4002b] mr-1.5">{i + 1}</span>{it.title}
        </h2>
        {it.condition && <p className="text-sm text-slate-500 mt-1">Condition: {it.condition}</p>}
        {it.description && <p className={`text-sm text-slate-600 mt-1 whitespace-pre-line ${more ? '' : 'line-clamp-3'}`}>{it.description}</p>}
        {it.description.length > 120 && (
          <button type="button" onClick={() => setMore(!more)} className="min-h-[32px] text-sm font-semibold text-slate-800 underline underline-offset-2">{more ? 'Show less' : 'Read all'}</button>
        )}
        {photos.length > 1 && (
          <ul className="flex flex-wrap gap-1.5 mt-2">
            {photos.map((p, n) => (
              <li key={p.thumb}>
                <button type="button" onClick={() => setViewing(n)} aria-label={`Open photo ${n + 1} of ${photos.length}`}>
                  <img src={p.thumb} alt="" loading="lazy" className="w-14 h-14 object-cover rounded-lg bg-slate-100" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {viewing != null && <PhotoViewer photos={photos} start={viewing} title={it.title} onClose={() => setViewing(null)} />}
        <div className="flex flex-wrap gap-x-6 gap-y-1 mt-2">
          <div className="text-xs text-slate-500"><strong className="block text-2xl leading-tight text-slate-900 font-extrabold">{it.ask == null ? 'Not set' : money(it.ask)}</strong>Asking</div>
          <div className="text-xs text-slate-500"><strong className="block text-2xl leading-tight text-slate-900 font-extrabold">{lowText(it.low)}</strong>Lowest</div>
        </div>
        {it.ask != null && (
          <p className="text-sm text-slate-700 mt-1.5">You get about <b>{money(it.ask * 0.85)}</b> if it sells at asking.</p>
        )}

        {it.requestWaiting ? (
          <p className="mt-3 text-sm font-semibold text-amber-700">Thomas already has your change for this one.</p>
        ) : (
          <>
            <label className={`mt-3 flex items-center gap-2.5 min-h-[44px] px-3 py-1.5 w-fit rounded-xl border-2 font-semibold cursor-pointer ${ticked ? 'border-emerald-600 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-800'}`}>
              <input type="checkbox" className="w-6 h-6 accent-emerald-600" checked={ticked} disabled={saving} onChange={(e) => tick([it.id], e.target.checked)} />
              Prices look good
            </label>
            <p className="text-xs text-slate-500 min-h-[16px]" aria-live="polite">{saving ? 'Saving...' : ticked ? 'Saved' : ''}</p>
            <button type="button" onClick={() => set(it.id, { edit: !open })} className="mt-1 min-h-[44px] font-semibold text-slate-800 underline underline-offset-2">
              {open ? 'Hide' : 'Change price, title or description'}
            </button>
            {open && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1">
                <label className="text-xs text-slate-500">Your asking price
                  <input inputMode="numeric" placeholder={it.ask ?? ''} value={a.ask} onChange={(e) => set(it.id, { ask: e.target.value })} className="mt-1 w-full text-base p-2.5 border-2 border-slate-200 rounded-xl text-slate-900" />
                </label>
                <label className="text-xs text-slate-500">Your lowest price
                  <input inputMode="numeric" placeholder={it.low ?? ''} value={a.low} onChange={(e) => set(it.id, { low: e.target.value })} className="mt-1 w-full text-base p-2.5 border-2 border-slate-200 rounded-xl text-slate-900" />
                </label>
                <label className="text-xs text-slate-500 sm:col-span-2">Title
                  <input value={a.title ?? it.title} onChange={(e) => set(it.id, { title: e.target.value })} className="mt-1 w-full text-base p-2.5 border-2 border-slate-200 rounded-xl text-slate-900" />
                </label>
                <label className="text-xs text-slate-500 sm:col-span-2">Description
                  <textarea value={a.description ?? it.description} onChange={(e) => set(it.id, { description: e.target.value })} className="mt-1 w-full min-h-[96px] text-base p-2.5 border-2 border-slate-200 rounded-xl text-slate-900" />
                </label>
                <label className="text-xs text-slate-500 sm:col-span-2">Note
                  <textarea placeholder="Anything I should know?" value={a.note} onChange={(e) => set(it.id, { note: e.target.value })} className="mt-1 w-full min-h-[64px] text-base p-2.5 border-2 border-slate-200 rounded-xl text-slate-900" />
                </label>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  )
}

export default function Stuff2SoldPrices() {
  const { link } = useParams()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [ans, setAns] = useState({})
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(null)
  const [ticks, setTicks] = useState({})
  const [saving, setSaving] = useState({})
  const [tickErr, setTickErr] = useState('')
  const [showAll, setShowAll] = useState(false)
  // Approved items are tucked away as of loading or switching views, so a fresh
  // tick stays on screen and can be undone.
  const [tucked, setTucked] = useState(new Set())

  useEffect(() => {
    document.title = 'Your Stuff2Sold prices'
    call({ action: 'get', link }).then((d) => { setTucked(new Set(d.items.filter((it) => it.approved).map((it) => it.id))); setData(d) }).catch((e) => setErr(e.message))
  }, [link])

  const get = (id) => ans[id] ?? { edit: false, ask: '', low: '', note: '' }
  const set = (id, patch) => setAns((p) => ({ ...p, [id]: { ...get(id), ...patch } }))
  const ticked = (it) => ticks[it.id] ?? it.approved

  // A tick is saved as soon as it is tapped; it is put back if saving fails.
  async function tick(ids, approved) {
    if (!ids.length) return
    const mark = (v) => Object.fromEntries(ids.map((id) => [id, v]))
    const before = Object.fromEntries(items.filter((it) => ids.includes(it.id)).map((it) => [it.id, ticked(it)]))
    setTickErr('')
    setTicks((p) => ({ ...p, ...mark(approved) }))
    setSaving((p) => ({ ...p, ...mark(true) }))
    try {
      await call({ action: 'approve', link, ticks: ids.map((itemId) => ({ itemId, approved })) })
    } catch (e) {
      setTicks((p) => ({ ...p, ...before }))
      setTickErr(`Your tick was not saved. ${e.message}`)
    } finally {
      setSaving((p) => ({ ...p, ...mark(false) }))
    }
  }

  const items = useMemo(() => data?.items ?? [], [data])
  const totals = useMemo(() => {
    let ask = 0, low = 0
    for (const it of items) { ask += it.ask ?? 0; low += it.low ?? 0 }
    return { ask, low, keep: ask * 0.85 }
  }, [items])

  const changed = items.filter((it) => {
    const a = get(it.id)
    return a.ask.trim() || a.low.trim() || a.note.trim() || (a.title != null && a.title.trim() !== it.title) || (a.description != null && a.description.trim() !== it.description)
  })

  const left = items.filter((it) => !ticked(it) && !it.requestWaiting).length
  const waitingCount = items.filter((it) => it.requestWaiting).length
  const approvedCount = items.filter((it) => ticked(it)).length
  const hiddenNow = !showAll && items.some((it) => tucked.has(it.id))
  function toggleShowAll() {
    setTucked(new Set(items.filter((it) => ticked(it)).map((it) => it.id)))
    setShowAll((v) => !v)
  }

  async function send() {
    setSending(true); setErr('')
    try {
      const answers = changed.map((it) => {
        const a = get(it.id)
        return { itemId: it.id, title: a.title != null && a.title.trim() !== it.title ? a.title.trim() : undefined, description: a.description != null && a.description.trim() !== it.description ? a.description.trim() : undefined, ask: a.ask.trim() || undefined, low: a.low.trim() || undefined, note: a.note.trim() || undefined }
      })
      setDone(await call({ action: 'submit', link, answers }))
    } catch (e) {
      setErr(e.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="bg-[#e4002b] text-white px-4 pt-5 pb-6">
        <div className="max-w-3xl mx-auto">
          <p className="font-extrabold text-sm mb-3.5">Stuff2Sold</p>
          <h1 className="font-extrabold text-3xl sm:text-5xl leading-[1.05] mb-3">
            {data ? `Your ${items.length} item${items.length === 1 ? ' is' : 's are'} priced and ready for your OK` : 'Your Stuff2Sold prices'}
          </h1>
          {data && (
            <p className="max-w-[60ch]">
              Hi {data.name}! The first price is what I will list it for. The lowest is the least I will take without checking with you. Tick the ones that look good. To change any, type what you would like and send it at the bottom.
            </p>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4">
        {err && !data && <p className="py-10 text-lg">{err}</p>}
        {!data && !err && <p className="py-10 text-slate-500">Loading your items...</p>}

        {data && done && (
          <div className="my-10 p-5 rounded-2xl bg-emerald-50 border border-emerald-200">
            <h2 className="text-2xl font-extrabold text-emerald-800 mb-2">Thank you! I got your changes.</h2>
            <p className="text-slate-700">
              {done.approved > 0 && `${done.approved} price${done.approved === 1 ? '' : 's'} approved. `}
              {done.changes > 0 && `${done.changes} change${done.changes === 1 ? '' : 's'} sent to Thomas to look at. `}
              {done.skipped > 0 && `${done.skipped} left alone because Thomas already has a change for it. `}
              You can close this page.
            </p>
          </div>
        )}

        {tickErr && <p className="fixed bottom-3 inset-x-3 z-40 mx-auto max-w-md rounded-xl bg-red-700 text-white font-semibold p-3 text-center" role="alert">{tickErr}</p>}

        {data && !done && (
          <>
            <div className="grid grid-cols-3 gap-px bg-slate-200 border-b-[3px] border-slate-900">
              {[['Total asking', money(totals.ask)], ['Total lowest', money(totals.low)], ['You get at asking', money(totals.keep)]].map(([k, v]) => (
                <div key={k} className="bg-white px-3 py-3.5"><b className="block text-2xl sm:text-3xl font-extrabold leading-tight">{v}</b><span className="text-xs text-slate-500">{k}</span></div>
              ))}
            </div>

            <ol className="list-decimal pl-5 pt-4 space-y-1">
              <li>Tick <b>Prices look good</b> on each item you are happy with. Each tick saves by itself.</li>
              <li>To change one, tap <b>Change price, title or description</b> and type what you would like.</li>
              <li>If you changed anything, tap <b>Send my changes</b> at the bottom.</li>
            </ol>
            <button type="button" disabled={Object.values(saving).some(Boolean)} onClick={() => tick(items.filter((it) => !ticked(it) && !it.requestWaiting).map((it) => it.id), true)} className="mt-3 min-h-[44px] px-4 rounded-xl border-2 border-slate-900 font-semibold">Tick all as good</button>

            {items.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <p className="font-extrabold text-lg" aria-live="polite">
                  {left ? `${left} left to review` : 'Nothing left to review'}
                  {waitingCount > 0 && <span className="font-normal text-sm text-slate-500"> · {waitingCount} waiting on Thomas</span>}
                </p>
                {(showAll || approvedCount > 0) && (
                  <button type="button" onClick={toggleShowAll} aria-pressed={showAll} className="min-h-[44px] px-4 rounded-xl border-2 border-slate-200 font-semibold">
                    {showAll ? 'Hide approved' : `Show all ${items.length}`}
                  </button>
                )}
              </div>
            )}
            <ul className="mt-2">
              {items.map((it, i) => (hiddenNow && tucked.has(it.id)) ? null : <Item key={it.id} it={it} i={i} a={get(it.id)} set={set} ticked={ticked(it)} saving={!!saving[it.id]} tick={tick} />)}
            </ul>
            {items.length === 0 && <p className="py-8 text-slate-600">You have no items waiting on prices right now.</p>}

            <section className="my-6 mb-10 p-5 bg-slate-100 rounded-2xl border-t-[6px] border-[#e4002b]">
              <h2 className="text-2xl font-extrabold mb-2">Send me your changes</h2>
              <p className="text-slate-700">{changed.length ? `You are sending changes on ${changed.length} item${changed.length === 1 ? '' : 's'}.` : 'Nothing to send. Your ticks are already saved.'}</p>
              {err && <p className="mt-2 font-semibold text-red-700" role="alert">{err}</p>}
              <button type="button" disabled={!changed.length || sending} onClick={send} className="mt-3 min-h-[48px] px-6 rounded-xl bg-[#e4002b] text-white font-semibold text-base disabled:opacity-40">
                {sending ? 'Sending...' : 'Send my changes'}
              </button>
              <p className="mt-3 text-sm text-slate-500">Changes are not saved until you tap this button.</p>
            </section>
          </>
        )}
      </main>
    </div>
  )
}
