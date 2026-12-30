import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { clockAt } from '../lib/centralDate'
import {
  SOURCES, MOVE_SOURCES, addCallRow, addLogRow, addStep, changeSteps, deleteLogRow, saveTarget, setTaskStatus,
} from '../lib/progress'
import { summarize } from '../lib/progressMath'

// One store for /progress and the Dashboard card, so a tick in one shows in the other.
// Each source keeps its own state: a failed read keeps the last good data and is
// flagged, and never touches the other sources.
const FRESH_MS = 60_000
const STEPS_EVERY_MS = 5 * 60_000
const READ_TIMES_KEY = 'shep_progress_read_at' // times only, never data
const FIRST_KEY = 'shep_progress_first' // the step picked with "Do this first": its record ID and the day

// `state` holds one entry per source. `ui` holds what both screens must agree on:
// the step he put first, the goal being asked "what's next?", and when to scroll up.
let state = {}
let ui = { first: readFirst(), ask: null, jump: 0 }
let generation = 0
const listeners = new Set()

function set(next) {
  state = next
  listeners.forEach((l) => l())
}
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }
const getState = () => state

const getUi = () => ui
function setUi(change) {
  ui = { ...ui, ...change }
  listeners.forEach((l) => l())
}

function readFirst() {
  try { return JSON.parse(localStorage.getItem(FIRST_KEY)) } catch { return null }
}

// Typed text that isn't saved yet, so a refresh of the list or a visit to another page doesn't lose it.
const drafts = new Map()

/** Text for one form. It stays until it is saved or cancelled. */
export function useDraft(key, initial = '') {
  const [text, setText] = useState(() => drafts.get(key) ?? initial)
  return {
    text,
    set: (value) => { drafts.set(key, value); setText(value) },
    clear: () => { drafts.delete(key); setText(initial) },
  }
}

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
  if (event !== 'SIGNED_OUT') return
  generation++
  drafts.clear()
  try { localStorage.removeItem(FIRST_KEY) } catch { /* storage unavailable */ }
  ui = { first: null, ask: null, jump: 0 }
  set({})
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
  /** `changes` is [{ id, change }], saved in one write. */
  async changeSteps(changes) {
    await changeSteps(changes)
    const byId = new Map(changes.map((c) => [c.id, c.change]))
    edit('steps', (steps) => steps.map((s) => (byId.has(s.id) ? { ...s, ...byId.get(s.id) } : s)))
  },
  async setTarget(entry) {
    const saved = await saveTarget(entry)
    edit('targets', (rows) => [...rows.filter((r) => r.id !== saved.id), saved])
    return saved
  },
  async setTask(task, status) {
    await setTaskStatus(task, status)
    edit('tasks', (tasks) => tasks.map((t) => (t.id === task.id ? { ...t, status } : t)))
  },
  /** Keeps a step on top for the day, on both screens. */
  keepFirst(id, day) {
    const first = { id, day }
    try { localStorage.setItem(FIRST_KEY, JSON.stringify(first)) } catch { /* storage unavailable */ }
    setUi({ first })
  },
  putFirst(id, day) {
    actions.keepFirst(id, day)
    setUi({ ask: null, jump: ui.jump + 1 })
  },
  askNext(goal) { setUi({ ask: goal, jump: ui.jump + 1 }) },
  skipAsk() { setUi({ ask: null }) },
}

/** The Central day and minute, kept right while the page stays open, across midnight too. */
function useClock() {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const timer = setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 10_000)
    return () => clearInterval(timer)
  }, [])
  return useMemo(() => clockAt(minute * 60_000), [minute])
}

const dataOf = (s) => s?.data

/**
 * @param {string[]} keys sources to read (a constant list from lib/progress.js)
 * @param {boolean} enabled false reads nothing at all
 */
export function useProgress(keys, enabled = true) {
  const all = useSyncExternalStore(subscribe, getState)
  const shared = useSyncExternalStore(subscribe, getUi)
  const clock = useClock()
  const { today } = clock

  useEffect(() => {
    if (!enabled) return
    // Never read on the way out: a phone can freeze that read and hand back old data later.
    const refresh = () => { if (document.visibilityState !== 'hidden') keys.forEach((k) => load(k)) }
    refresh()
    // A page left open overnight must not tick a step the night update has since replaced.
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') load('steps') }, STEPS_EVERY_MS)
    // Phones coming back to the page often send only the second of these.
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [keys, enabled, today]) // a new day reads again, since the night update changes the steps

  const retry = useCallback(() => keys.forEach((k) => { if (state[k]?.status === 'error') load(k, true) }), [keys])

  const steps = dataOf(all.steps), log = dataOf(all.log), tours = dataOf(all.tours)
  const runs = dataOf(all.runs), applications = dataOf(all.applications), targets = dataOf(all.targets)
  const failed = useMemo(() => new Set(Object.keys(all).filter((k) => all[k].status === 'error')), [all])
  const first = shared.first?.day === today ? shared.first.id : null
  const { ask } = shared
  const summary = useMemo(
    () => summarize({ steps, log, tours, runs, applications, targets }, clock, { failed, first, ask }),
    [steps, log, tours, runs, applications, targets, clock, failed, first, ask],
  )

  const waiting = (list) => list.some((k) => !all[k]?.status)
  return {
    all, today, clock, failed, retry, actions, summary, jump: shared.jump,
    movesFailed: MOVE_SOURCES.some((k) => failed.has(k)),
    movesWaiting: waiting(MOVE_SOURCES),
  }
}
