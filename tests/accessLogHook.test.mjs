// useAccessLog() returns { log }. Calling the returned object itself crashes the page on open,
// so every caller has to take `log` out of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src', import.meta.url))

test('every useAccessLog() caller destructures { log }', () => {
  const calls = readdirSync(SRC, { recursive: true }).filter((f) => /\.jsx?$/.test(f)).flatMap((f) =>
    readFileSync(join(SRC, f), 'utf8').split('\n')
      .filter((line) => /useAccessLog\(\)/.test(line) && !/function useAccessLog/.test(line))
      .map((line) => ({ f, line: line.trim() })))
  assert.ok(calls.length > 0)
  assert.deepEqual(calls.filter(({ line }) => !/^const \{ log \} = useAccessLog\(\);?$/.test(line)), [])
})
