// Stuff2Sold photo inbox. A file in Inbox is added (append only) to an item's Photos
// when its name is that item's tag ("7.jpg", "7-2.jpg") or the item lists it in
// "Photo files" ("IMG_4172, IMG_4173"). It moves to Done/<consignor> only once every
// item that wants it has it. Anything unclear stays in Inbox.
// Usage: node stuff2sold-photos.mjs [--dry-run]   (S2S_PHOTO_SECRET env var, never printed; uploads go through the stuff2sold-prices Supabase function)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = process.env.S2S_PHOTOS_ROOT || 'C:\\Users\\thoma\\Google Drive Streaming\\My Drive\\Stuff2Sold'
const INBOX = path.join(ROOT, 'Inbox')
const DONE = path.join(ROOT, 'Done')
const ENDPOINT = process.env.S2S_PHOTOS_ENDPOINT || 'https://zhboqhhjijktsanxhwjv.supabase.co/functions/v1/stuff2sold-prices'
const RESIZE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'resize.ps1')
const MAX_BYTES = 4 * 1024 * 1024 // keeps the request under the function's size limit
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic' }

const dry = process.argv.includes('--dry-run')
const secret = process.env.S2S_PHOTO_SECRET
const log = (m) => console.log(`${new Date().toISOString().slice(0, 19)} ${m}`)
const stem = (n) => n.trim().replace(/\.(jpe?g|png|gif|webp|heic|mov)$/i, '').toUpperCase()

async function post(body) {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-photo-secret': secret }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${res.status} ${data?.error || ''}`.trim())
  return data
}

// S2S_PHOTOS_LIST is a JSON file in the photoList shape, for a one-off run or a test.
async function photoList() {
  if (process.env.S2S_PHOTOS_LIST) return JSON.parse(fs.readFileSync(process.env.S2S_PHOTOS_LIST, 'utf8')).items
  return (await post({ action: 'photoList' })).items
}

const safeName = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 60) || 'Unknown'

function moveInto(file, dir) {
  fs.mkdirSync(dir, { recursive: true })
  let dest = path.join(dir, path.basename(file))
  if (fs.existsSync(dest)) { const e = path.extname(dest); dest = dest.slice(0, -e.length) + `-${Date.now()}` + e }
  fs.renameSync(file, dest)
  return dest
}

const filesIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [])
  .filter((d) => d.isFile() && d.name !== 'desktop.ini' && !d.name.startsWith('.') && TYPES[path.extname(d.name).toLowerCase()])
  .map((d) => path.join(dir, d.name)).sort()

// Big or listed photos are sent as a smaller upright JPEG under the same file name.
function payload(file, shrink) {
  const name = path.basename(file)
  const ext = path.extname(name).toLowerCase()
  const size = fs.statSync(file).size
  if (['.jpg', '.jpeg', '.png'].includes(ext) && (shrink || size > MAX_BYTES)) {
    const out = path.join(os.tmpdir(), `s2s-${process.pid}.jpg`)
    try {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', RESIZE, '-In', file, '-Out', out], { stdio: 'pipe', windowsHide: true, timeout: 60000 })
      return { filename: ext === '.png' ? name.slice(0, -4) + '.jpg' : name, contentType: 'image/jpeg', file: fs.readFileSync(out).toString('base64') }
    } finally {
      fs.rmSync(out, { force: true })
    }
  }
  if (size > MAX_BYTES) throw new Error(`${(size / 1048576).toFixed(1)} MB is over the 4 MB limit and this type cannot be resized`)
  return { filename: name, contentType: TYPES[ext], file: fs.readFileSync(file).toString('base64') }
}

async function main() {
  if (!secret) { log('Stopped: S2S_PHOTO_SECRET is not set.'); process.exit(1) }
  if (!fs.existsSync(INBOX)) { log(`Stopped: Inbox not found at ${INBOX}`); process.exit(1) }

  const inbox = filesIn(INBOX)
  const done = filesIn(DONE).concat(fs.existsSync(DONE) ? fs.readdirSync(DONE, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => filesIn(path.join(DONE, d.name))) : [])
  // Inbox wins over Done, so a newer file with the same name is the one used.
  const byStem = new Map()
  for (const f of [...inbox, ...done]) if (!byStem.has(stem(path.basename(f)))) byStem.set(stem(path.basename(f)), f)

  // file -> the items that want it
  const wants = new Map()
  const want = (file, tag, listed) => {
    const w = wants.get(file) ?? wants.set(file, new Map()).get(file)
    w.set(tag, { listed: listed || !!w.get(tag)?.listed, has: !!w.get(tag)?.has })
    return w.get(tag)
  }

  let list = null
  try { list = await photoList() } catch (e) { log(`ERROR could not read "Photo files" (${e.message}); only tag-named files this run.`) }
  for (const item of list ?? []) {
    const have = new Set(item.photos.map(stem))
    for (const name of new Set(item.files.split(/[,;\n]+/).map(stem).filter(Boolean))) {
      const file = byStem.get(name)
      if (!file) { if (!have.has(name)) log(`MISSING ${name} for item tag ${item.tag}: not in Inbox or Done.`); continue }
      want(file, item.tag, true).has = have.has(name)
    }
  }
  for (const file of inbox) {
    const m = /^(\d+)(?:[-_ ]\d+)?\.[a-z0-9]+$/i.exec(path.basename(file))
    if (m) want(file, Number(m[1]), false)
  }

  let added = 0, moved = 0, failed = 0
  for (const [file, items] of wants) {
    const name = path.basename(file)
    const inInbox = path.dirname(file) === INBOX
    let who = '', ok = true
    for (const [tag, w] of items) {
      if (w.has) continue
      try {
        if (dry) {
          const r = await post({ action: 'photo', tag, ...payload(file, w.listed), file: '', dryRun: true })
          log(`WOULD ADD ${name} -> item tag ${tag} (${r.item})`)
          continue
        }
        const r = await post({ action: 'photo', tag, ...payload(file, w.listed) })
        who ||= safeName(r.consignor)
        if (!r.already) added++
        log(`${r.already ? 'ALREADY THERE' : 'ADDED'} ${name} -> item tag ${tag} (${r.item})`)
      } catch (e) {
        ok = false; failed++; log(`LEFT ${name} for item tag ${tag}: ${e.message}`)
      }
    }
    // Without the list we cannot know who else wants a file, but a tag-named file is safe to move.
    if (dry || !inInbox || !ok) continue
    try {
      if (!who) {
        // Every item had it before this run: ask the function whose it is.
        const [tag] = items.keys()
        who = safeName((await post({ action: 'photo', tag, filename: name, contentType: TYPES[path.extname(name).toLowerCase()], file: '', dryRun: true })).consignor)
      }
      log(`MOVED ${name} to ${moveInto(file, path.join(DONE, who))}`); moved++
    } catch (e) {
      failed++; log(`Could not move ${name} (${e.message}); next run will try again.`)
    }
  }
  if (added || moved || failed || dry) log(`Run end${dry ? ' (dry run)' : ''}. Added ${added}, moved ${moved}, failed ${failed}.`)
}
main().catch((e) => { log(`Failed: ${e.message}`); process.exit(1) })
