// Pure checks for the public payout form. Plain JS so Node can test it.
export const METHODS = ['Cash', 'Venmo', 'Zelle', 'Cash App', 'Check']
const APP_METHODS = new Set(['Venmo', 'Zelle', 'Cash App'])

export const digits = (s) => String(s ?? '').replace(/\D/g, '')
// Last 10 digits, so "+1 (931) 555-0100" and "931-555-0100" match.
export const phoneKey = (s) => digits(s).slice(-10)

// Longest run of digits, allowing the spaces and dashes people type in numbers.
const longestNumber = (s) => Math.max(0, ...(String(s).match(/\d(?:[ .-]?\d)*/g) ?? []).map((m) => digits(m).length))

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max)

// -> { spam: true } | { error } | { value }
export function checkForm(body) {
  if (clean(body?.website, 200) !== '') return { spam: true }
  if (!(Number(body?.elapsedMs) >= 3000)) return { error: 'That was quick. Wait a few seconds and send it again.' }

  const v = {
    name: clean(body?.name, 80).replace(/\s+/g, ' '),
    phone: clean(body?.phone, 30),
    email: clean(body?.email, 120).toLowerCase(),
    method: clean(body?.method, 20),
    handle: clean(body?.handle, 80),
    notes: clean(body?.notes, 500),
  }
  if (!v.name) return { error: 'Enter your name.' }
  const d = digits(v.phone)
  if (d.length < 10 || d.length > 15 || /[^\d\s()+.-]/.test(v.phone)) return { error: 'Enter a phone number with area code.' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return { error: 'Enter a valid email address.' }
  if (!METHODS.includes(v.method)) return { error: 'Choose how you want to be paid.' }
  if (!APP_METHODS.has(v.method)) v.handle = ''
  else if (!v.handle) return { error: `Enter your ${v.method} handle.` }

  // No bank or card numbers. A Zelle handle may be a phone number (10 or 11 digits).
  const handleIsPhone = v.method === 'Zelle' && /^\+?1?[\s.(-]*\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}$/.test(v.handle)
  const notesWithoutPhones = v.notes.replace(/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, '')
  if ((!handleIsPhone && longestNumber(v.handle) >= 8) || longestNumber(notesWithoutPhones) >= 8) {
    return { error: 'Please do not enter bank or card numbers.' }
  }
  return { value: v }
}
