#!/usr/bin/env node
// Checks that a task can discriminate before any money is spent on it: the hidden cases all
// pass on the reference solution and at least one fails on the naive solution, and the
// fixture's own test command passes untouched.
//
//   node bench/bench.mjs gate [<task>...]      (every task when none is named)
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

function stage(task, overlay) {
  const dir = mkdtempSync(join(tmpdir(), `cruise-gate-${task}-`))
  const base = join(here, '..', 'tasks', task)
  if (existsSync(join(base, 'fixture'))) cpSync(join(base, 'fixture'), dir, { recursive: true })
  if (overlay) cpSync(join(base, overlay), dir, { recursive: true })
  return dir
}

function hidden(task, dir) {
  const r = spawnSync(process.execPath, [join(here, 'check.mjs'), task, dir], { encoding: 'utf8', timeout: 300000 })
  if (r.status !== 0) throw new Error(`check.mjs failed for ${task}: ${r.stderr}`)
  return JSON.parse(r.stdout)
}

let failed = false
for (const task of process.argv.length > 2 ? process.argv.slice(2) : readdirSync(join(here, '..', 'tasks'))) {
  const meta = JSON.parse(readFileSync(join(here, '..', 'tasks', task, 'task.json'), 'utf8'))
  const dirs = []
  try {
    const ref = stage(task, 'reference')
    const naive = stage(task, 'naive')
    dirs.push(ref, naive)
    const onRef = hidden(task, ref)
    const onNaive = hidden(task, naive)
    const refOk = onRef.passed === onRef.total
    const naiveOk = onNaive.passed < onNaive.total
    console.log(`${task}: reference ${onRef.passed}/${onRef.total}${refOk ? '' : '  <-- must be all'}, naive ${onNaive.passed}/${onNaive.total}${naiveOk ? '' : '  <-- must miss some'}`)
    for (const c of onRef.cases.filter(c => !c.pass)) console.log(`  reference fails ${c.id}: ${c.error}`)
    console.log(`  naive misses: ${onNaive.cases.filter(c => !c.pass).map(c => c.id).join(', ') || '(none)'}`)
    if (!refOk || !naiveOk) failed = true
    if (meta.ownTests) {
      for (const [label, overlay] of [['fixture', null], ['reference', 'reference']]) {
        if (label === 'fixture' && !existsSync(join(here, '..', 'tasks', task, 'fixture', 'package.json'))) continue
        const dir = stage(task, overlay)
        dirs.push(dir)
        const r = spawnSync(meta.ownTests, { cwd: dir, shell: true, encoding: 'utf8', timeout: 120000 })
        console.log(`  own tests on ${label}: ${r.status === 0 ? 'pass' : `exit ${r.status}`}`)
        if (r.status !== 0) failed = true
      }
    }
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
  }
}
process.exit(failed ? 1 : 0)
