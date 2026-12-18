// Public, no-login payout info form for Stuff2Sold consignors (#/s2s-payout).
// No Airtable access and no tokens: submits only through the stuff2sold-payout
// edge function.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const METHODS = ['Cash', 'Venmo', 'Zelle', 'Cash App', 'Check']

const HANDLE_META = {
  Venmo:      { label: 'Venmo handle',         placeholder: '@your-name' },
  Zelle:      { label: 'Zelle email or phone', placeholder: 'Email or phone number' },
  'Cash App': { label: 'Cash App $cashtag',    placeholder: '$yourcashtag' },
}

async function submitPayout(body) {
  const { data, error } = await supabase.functions.invoke('stuff2sold-payout', { body })
  if (error) {
    let msg = ''
    try { msg = (await error.context?.json?.())?.error } catch { /* ignore */ }
    throw new Error(msg || 'Something went wrong. Try again in a minute.')
  }
  return data
}

export default function Stuff2SoldPayoutForm() {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [method, setMethod] = useState('')
  const [handle, setHandle] = useState('')
  const [notes, setNotes] = useState('')
  const [website, setWebsite] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const mountedAt = useRef(0)

  useEffect(() => {
    document.title = 'Stuff2Sold Payout Info'
    mountedAt.current = Date.now()
  }, [])

  const handleMeta = HANDLE_META[method] || null
  const needsHandle = Boolean(handleMeta)

  async function onSubmit(e) {
    e.preventDefault()
    setErr('')

    if (needsHandle && !handle.trim()) {
      setErr(`Please enter your ${handleMeta.label.toLowerCase()}.`)
      return
    }

    setSending(true)
    try {
      await submitPayout({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        method,
        handle: needsHandle ? handle.trim() : '',
        notes: notes.trim(),
        website,
        elapsedMs: mountedAt.current ? Date.now() - mountedAt.current : 0,
      })
      setDone(true)
    } catch (error) {
      setErr(error.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="bg-[#e4002b] text-white px-4 pt-5 pb-6">
        <div className="max-w-xl mx-auto">
          <p className="font-extrabold text-sm mb-3.5">Stuff2Sold</p>
          <h1 className="font-extrabold text-3xl sm:text-4xl leading-[1.05] mb-3">
            Where should I send your payout?
          </h1>
          <p className="max-w-[56ch]">
            Share your contact info and how you would like to be paid when your items sell.
          </p>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 py-6">
        {done ? (
          <div className="my-4 p-5 rounded-2xl bg-emerald-50 border border-emerald-200">
            <h2 className="text-2xl font-extrabold text-emerald-800 mb-2">Thank you! I got your payout info.</h2>
            <p className="text-slate-700">
              I will use this when sending your payout for sold items. You can close this page.
            </p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm font-medium text-amber-900">
              Do not enter bank or card numbers.
            </div>

            <div style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }} aria-hidden="true">
              <label htmlFor="s2s-website">Website</label>
              <input
                id="s2s-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            <label className="block text-sm font-semibold text-slate-800">
              Name <span className="text-[#e4002b]">*</span>
              <input
                type="text"
                required
                maxLength={80}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full min-h-[44px] text-base font-normal px-3 py-2.5 border-2 border-slate-200 rounded-xl text-slate-900"
              />
            </label>

            <label className="block text-sm font-semibold text-slate-800">
              Phone <span className="text-[#e4002b]">*</span>
              <input
                type="tel"
                required
                maxLength={30}
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full min-h-[44px] text-base font-normal px-3 py-2.5 border-2 border-slate-200 rounded-xl text-slate-900"
              />
            </label>

            <label className="block text-sm font-semibold text-slate-800">
              Email <span className="text-[#e4002b]">*</span>
              <input
                type="email"
                required
                maxLength={120}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full min-h-[44px] text-base font-normal px-3 py-2.5 border-2 border-slate-200 rounded-xl text-slate-900"
              />
            </label>

            <label className="block text-sm font-semibold text-slate-800">
              Payout method <span className="text-[#e4002b]">*</span>
              <select
                required
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="mt-1 w-full min-h-[44px] text-base font-normal px-3 py-2.5 border-2 border-slate-200 rounded-xl bg-white text-slate-900"
              >
                <option value="">Choose a method...</option>
                {METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>

            {needsHandle && (
              <label className="block text-sm font-semibold text-slate-800">
                {handleMeta.label} <span className="text-[#e4002b]">*</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder={handleMeta.placeholder}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="mt-1 w-full min-h-[44px] text-base font-normal px-3 py-2.5 border-2 border-slate-200 rounded-xl text-slate-900"
                />
              </label>
            )}

            <label className="block text-sm font-semibold text-slate-800">
              Notes <span className="text-slate-500 font-normal">(optional)</span>
              <textarea
                maxLength={500}
                placeholder="Anything else I should know?"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full min-h-[96px] text-base font-normal px-3 py-2.5 border-2 border-slate-200 rounded-xl text-slate-900"
              />
            </label>

            {err && (
              <p className="font-semibold text-red-700 text-sm" role="alert">{err}</p>
            )}

            <button
              type="submit"
              disabled={sending}
              className="w-full min-h-[48px] px-6 rounded-xl bg-[#e4002b] text-white font-semibold text-base disabled:opacity-40"
            >
              {sending ? 'Sending...' : 'Save payout info'}
            </button>
          </form>
        )}
      </main>
    </div>
  )
}
