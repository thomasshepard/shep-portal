// Stuff2Sold photo inbox. Files in Inbox named by item tag ("7.jpg", "7-2.jpg") are
// added (append only) to that item's Photos field in Airtable, then moved to
// Done/<consignor>. Anything unclear stays in Inbox and is logged.
// Usage: node stuff2sold-photos.mjs [--dry-run]   (S2S_PHOTO_SECRET env var, never printed; uploads go through the stuff2sold-prices Supabase function)
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.S2S_PHOTOS_ROOT || 'C:\\Users\\thoma\\Google Drive Streaming\\My Drive\\Stuff2Sold'
const INBOX = path.join(ROOT, 'Inbox')
const DONE = path.join(ROOT, 'Done')
const ENDPOINT = 'https://zhboqhhjijktsanxhwjv.supabase.co/functions/v1/stuff2sold-prices'
const MAX_BYTES = 4 * 1024 * 1024 // keeps the request under the function's size limit
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic' }

const dry = process.argv.includes('--dry-run')
const secret = process.env.S2S_PHOTO_SECRET
const log = (m) => console.log(`${new Date().toISOString().slice(0, 19)} ${m}`)

async function send(body) {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-photo-secret': secret }, body: JSON.stringify({ action: 'photo', ...body }) })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${res.status} ${data?.error || ''}`.trim())
  return data
}

const safeName = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 60) || 'Unknown'

function moveInto(file, dir) {
  fs.mkdirSync(dir, { recursive: true })
  let dest = path.join(dir, path.basename(file))
  if (fs.existsSync(dest)) { const e = path.extname(dest); dest = dest.slice(0, -e.length) + `-${Date.now()}` + e }
  fs.renameSync(file, dest)
  return dest
}

async function main() {
  if (!secret) { log('Stopped: S2S_PHOTO_SECRET is not set.'); process.exit(1) }
  if (!fs.existsSync(INBOX)) { log(`Stopped: Inbox not found at ${INBOX}`); process.exit(1) }
  const files = fs.readdirSync(INBOX, { withFileTypes: true }).filter((d) => d.isFile() && d.name !== 'desktop.ini' && !d.name.startsWith('.')).map((d) => d.name).sort()
  log(`Run start${dry ? ' (dry run)' : ''}. ${files.length} file(s) in Inbox.`)
  const counts = { added: 0, left: 0 }

  for (const name of files) {
    const full = path.join(INBOX, name)
    const m = /^(\d+)(?:[-_ ]\d+)?\.([a-z0-9]+)$/i.exec(name)
    const ext = path.extname(name).toLowerCase()
    if (!m || !TYPES[ext]) { log(`LEFT ${name}: name is not like 7.jpg or 7-2.jpg, or not a photo type.`); counts.left++; continue }
    const tag = Number(m[1])
    try {
      const size = fs.statSync(full).size
      if (size > MAX_BYTES) { log(`LEFT ${name}: ${(size / 1048576).toFixed(1)} MB is over the 4 MB limit.`); counts.left++; continue }
      const r = await send({ tag, filename: name, contentType: TYPES[ext], file: dry ? '' : fs.readFileSync(full).toString('base64'), dryRun: dry })
      const who = safeName(r.consignor)
      if (dry) { log(`WOULD ADD ${name} -> item tag ${tag} (${r.item}), then move to Done/${who}`); continue }
      try {
        const dest = moveInto(full, path.join(DONE, who))
        log(`${r.already ? 'ALREADY THERE' : 'ADDED'} ${name} -> item tag ${tag} (${r.item}); moved to ${dest}`)
      } catch (e) {
        log(`ADDED ${name} -> item tag ${tag} (${r.item}) but could not move it (${e.message}); next run will only move it.`)
      }
      counts.added++
    } catch (e) {
      log(`LEFT ${name}: ${e.message}`); counts.left++
    }
  }
  log(`Run end. Added ${counts.added}, left in Inbox ${counts.left}.`)
}
main().catch((e) => { log(`Failed: ${e.message}`); process.exit(1) })
