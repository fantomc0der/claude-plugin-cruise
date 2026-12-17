#!/usr/bin/env node
// Re-runs the hidden cases against every finished run under a runs directory and rewrites
// each run's hidden.json and the hidden block of its result.json, so every run is scored
// against the same version of the suite.
//
//   node bench/rescore.mjs --runs <dir>
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const at = process.argv.indexOf('--runs')
const runs = resolve(at >= 0 ? process.argv[at + 1] : '.')

for (const task of readdirSync(runs)) {
  for (const cell of readdirSync(join(runs, task))) {
    const dir = join(runs, task, cell)
    const file = join(dir, 'result.json')
    if (!existsSync(file)) continue
    const check = spawnSync(process.execPath, [join(here, 'lib', 'check.mjs'), task, join(dir, 'work')], { encoding: 'utf8', timeout: 600000 })
    const hidden = JSON.parse(check.stdout)
    const result = JSON.parse(readFileSync(file, 'utf8'))
    const before = `${result.hidden.passed}/${result.hidden.total}`
    result.hidden = { passed: hidden.passed, total: hidden.total, failed: hidden.cases.filter(c => !c.pass).map(c => c.id) }
    writeFileSync(join(dir, 'hidden.json'), JSON.stringify(hidden, null, 2) + '\n')
    writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
    console.log(`${task} ${cell}: ${before} -> ${hidden.passed}/${hidden.total}${result.hidden.failed.length ? `  missed ${result.hidden.failed.join(', ')}` : ''}`)
  }
}
