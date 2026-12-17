#!/usr/bin/env node
// Prepares blind judging: copies every run's diff under a random code, per task, next to the
// request and the starting project, and writes the code-to-run key beside the pack directory,
// where a judge given only the pack cannot see it.
//
//   node bench/bench.mjs pack --runs <dir> --out <dir> [--tasks a,b] [--labels bare,hint,cruise]
//
// Produces <out>/judge.md (the judge's instructions), <out>/<task>/request.md, <out>/<task>/base/,
// <out>/<task>/<code>.patch and <out>.key.json.
import { randomInt } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const arg = name => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
if (!arg('runs') || !arg('out')) {
  console.error('usage: node bench/bench.mjs pack --runs <dir> --out <dir> [--tasks a,b] [--labels bare,hint,cruise]')
  process.exit(2)
}
const runs = resolve(arg('runs'))
const out = resolve(arg('out'))
const tasks = arg('tasks')?.split(',')
const labels = arg('labels')?.split(',')
const key = {}

for (const task of readdirSync(runs)) {
  if ((tasks && !tasks.includes(task)) || !statSync(join(runs, task)).isDirectory()) continue
  const cells = readdirSync(join(runs, task)).filter(c => existsSync(join(runs, task, c, 'result.json')) && (!labels || labels.includes(c.replace(/-\d+$/, ''))))
  if (!cells.length) continue
  for (let i = cells.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[cells[i], cells[j]] = [cells[j], cells[i]]
  }
  const taskDir = join(here, '..', 'tasks', task)
  mkdirSync(join(out, task, 'base'), { recursive: true })
  copyFileSync(join(taskDir, 'request.md'), join(out, task, 'request.md'))
  if (existsSync(join(taskDir, 'fixture'))) cpSync(join(taskDir, 'fixture'), join(out, task, 'base'), { recursive: true })
  key[task] = {}
  cells.forEach((cell, i) => {
    const code = `S${String(i + 1).padStart(2, '0')}`
    const patch = readFileSync(join(runs, task, cell, 'diff.patch'), 'utf8')
    writeFileSync(join(out, task, `${code}.patch`), patch)
    key[task][code] = cell
  })
}
copyFileSync(join(here, '..', 'judge.md'), join(out, 'judge.md'))
writeFileSync(`${out}.key.json`, JSON.stringify(key, null, 2) + '\n')
console.log(`packed ${Object.values(key).reduce((n, t) => n + Object.keys(t).length, 0)} diffs; key at ${out}.key.json`)
