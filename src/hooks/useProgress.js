import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { centralToday } from '../lib/centralDate'
import {
  SOURCES, MOVE_SOURCES, addCallRow, addLogRow, addStep, deleteLogRow, setStepStatus,
} from '../lib/progress'
import { summarize } from '../lib/progressMath'

// One store for /progress and the Dashboard card, so a tick in one shows in the other.
// Each source keeps its own state: a failed read keeps the last good data and is
// flagged, and never touches the other sources.
const FRESH_MS = 60_000
const READ_TIMES_KEY = 'shep_progress_read_at' // times only, never data

let state = {}
let generation = 0
const listeners = new Set()

function set(next) {
  state = next
  listeners.forEach((l) => l())
}
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }
const getState = () => state

function readTimes() {
  try { return JSON.parse(localStorage.getItem(READ_TIMES_KEY)) || {} } catch { return {} }
}
function saveReadTime(key, at) {
  try { localStorage.setItem(READ_TIMES_KEY, JSON.stringify({ ...readTimes(), [key]: at })) } catch { /* storage unavailable */ }
}

const patchSource = (key, change) => set({ ...state, [key]: { ...state[key], ...change } })

async function load(key, force) {
  const current = state[key]
  if (current?.loading || (!force && current?.status === 'ok' && Date.now() - current.at < FRESH_MS)) return
  const started = generation
  const edits = current?.edits ?? 0
  patchSource(key, { loading: true })
  try {
    const data = await SOURCES[key]()
    if (started !== generation) return
    // A tap saved while this read was on its way may be missing from it, so read again.
    if ((state[key]?.edits ?? 0) !== edits) {
      patchSource(key, { loading: false })
      return load(key, true)
    }
    const at = Date.now()
    saveReadTime(key, at)
    patchSource(key, { loading: false, status: 'ok', data, at })
  } catch (e) {
    if (started !== generation) return
    console.error(`[progress] ${key} read failed:`, e.message)
    patchSource(key, { loading: false, status: 'error', at: state[key]?.at ?? readTimes()[key] ?? null })
  }
}

function edit(key, fn) {
  patchSource(key, { edits: (state[key]?.edits ?? 0) + 1 })
  // With nothing read yet, one saved row must not pass for the whole list. Read it instead.
  if (state[key].data) patchSource(key, { data: fn(state[key].data) })
  else load(key, true)
}

// Signing out drops everything, so the next person on this device starts empty.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') { generation++; set({}) }
})

const actions = {
  async log(entry) {
    const row = await addLogRow(entry)
    edit('log', (rows) => [...rows, row])
    return row
  },
  async sortCall(call, goal) {
    const row = await addCallRow(call, goal)
    edit('log', (rows) => [...rows, row])
    return row
  },
  async undoLog(id) {
    await deleteLogRow(id)
    edit('log', (rows) => rows.filter((r) => r.id !== id))
  },
  async addStep(step) {
    const saved = await addStep(step)
    edit('steps', (steps) => [...steps, saved])
    return saved
  },
  async setStep(id, status) {
    const change = await setStepStatus(id, status)
    edit('steps', (steps) => steps.map((s) => (s.id === id ? { ...s, ...change } : s)))
  },
}

/** Today's Central date, kept right across midnight while the page stays open. */
function useCentralToday() {
  const [today, setToday] = useState(() => centralToday())
  useEffect(() => {
    const timer = setInterval(() => setToday(centralToday()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return today
}

const dataOf = (s) => s?.data

/**
 * @param {string[]} keys sources to read (a constant list from lib/progress.js)
 * @param {boolean} enabled false reads nothing at all
 */
export function useProgress(keys, enabled = true) {
  const all = useSyncExternalStore(subscribe, getState)
  const today = useCentralToday()

  useEffect(() => {
    if (!enabled) return
    const refresh = () => keys.forEach((k) => load(k))
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [keys, enabled])

  const retry = useCallback(() => keys.forEach((k) => { if (state[k]?.status === 'error') load(k, true) }), [keys])

  const steps = dataOf(all.steps), log = dataOf(all.log), tours = dataOf(all.tours)
  const runs = dataOf(all.runs), applications = dataOf(all.applications)
  const summary = useMemo(
    () => summarize({ steps, log, tours, runs, applications }, today),
    [steps, log, tours, runs, applications, today],
  )

  const failed = useMemo(() => new Set(Object.keys(all).filter((k) => all[k].status === 'error')), [all])
  const waiting = (list) => list.some((k) => !all[k]?.status)
  return {
    all, today, failed, retry, actions, summary,
    waiting,
    movesFailed: MOVE_SOURCES.some((k) => failed.has(k)),
    movesWaiting: waiting(MOVE_SOURCES),
  }
}
