import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimate, plan } from '../../bench/bench.mjs'

const TASKS = ['duration', 'notes']

test('bench plan: one cell per task, arm and repetition, with a git ref in the label', () => {
  const cells = plan({ tasks: 'notes', arms: 'bare,cruise,cruise@origin/main', reps: '2' }, TASKS)
  assert.deepEqual(
    cells.map(c => `${c.task} ${c.label}-${c.rep}`),
    ['notes bare-1', 'notes bare-2', 'notes cruise-1', 'notes cruise-2', 'notes cruise-origin-main-1', 'notes cruise-origin-main-2'],
  )
  assert.equal(cells[4].arm, 'cruise')
  assert.equal(cells[4].ref, 'origin/main')
  assert.equal(cells[2].ref, null)
})

test('bench plan: every task and bare against cruise by default', () => {
  assert.deepEqual(
    plan({}, TASKS).map(c => `${c.task} ${c.label}-${c.rep}`),
    ['duration bare-1', 'notes bare-1', 'duration cruise-1', 'notes cruise-1'],
  )
})

test('bench plan: refuses what it cannot run', () => {
  assert.throws(() => plan({ tasks: 'nope' }, TASKS), /no task nope/)
  assert.throws(() => plan({ arms: 'fast' }, TASKS), /no arm fast/)
  assert.throws(() => plan({ arms: 'bare@main' }, TASKS), /no arm bare@main/)
  assert.throws(() => plan({ arms: 'omc' }, TASKS), /needs --omc/)
  assert.throws(() => plan({ reps: '0' }, TASKS), /--reps/)
})

test('bench estimate: the mean of the most recently run variant, falling back to the default model', () => {
  const baseline = [
    { task: 'notes', arm: 'cruise', label: 'cruise', model: 'claude-opus-5-5', cost_usd: 1.7, started_at: '2026-12-16T10:00:00Z' },
    { task: 'notes', arm: 'cruise', label: 'cruise-v3', model: 'claude-opus-5-5', cost_usd: 0.7, started_at: '2026-12-16T19:00:00Z' },
    { task: 'notes', arm: 'cruise', label: 'cruise-v3', model: 'claude-opus-5-5', cost_usd: 0.9, started_at: '2026-12-16T19:05:00Z' },
  ]
  const cell = { task: 'notes', arm: 'cruise' }
  assert.equal(estimate(cell, 'claude-opus-5-5', baseline).usd.toFixed(2), '0.80')
  assert.deepEqual(estimate(cell, 'claude-haiku-5-5', baseline).from, 'claude-opus-5-5')
  assert.equal(estimate({ task: 'duration', arm: 'bare' }, 'claude-opus-5-5', baseline).usd, null)
})
