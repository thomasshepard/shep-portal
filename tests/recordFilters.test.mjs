import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ruleKind, recordAllowed, writeAllowed, TASKS_BASE_ID } from '../supabase/functions/_shared/recordFilters.ts'

const va = { id: 'u1', role: 'va', can_view_workstreams: true }
const ids = ['tblFVuPmkRhSHaz3p', 'tbl8MmmWebcHQfwj3', 'tblMe9Ym0G1UKJuag']

test('the three Progress tables are refused to everyone but admins, by ID or by name', () => {
  for (const id of ids) {
    assert.equal(ruleKind(TASKS_BASE_ID, { id, name: '' }, va), 'progress')
    assert.equal(ruleKind(TASKS_BASE_ID, { id, name: '' }, { id: 'u2', role: 'admin' }), null)
  }
  for (const name of ['Progress Log', 'Next Steps', 'progress goals ']) {
    assert.equal(ruleKind(TASKS_BASE_ID, { id: '', name }, { id: 'u3', role: 'member' }), 'progress')
  }
  const t = { id: ids[0], name: 'Progress Log' }
  assert.equal(recordAllowed('progress', va, t, { fields: {} }).ok, false)
  assert.equal(writeAllowed('progress', va, t, null, {}).ok, false)
})

test('the Tasks table keeps its own rule', () => {
  assert.equal(ruleKind(TASKS_BASE_ID, { id: 'tbl3Di18kSLwEj1vN', name: 'Tasks' }, va), 'tasks')
})
