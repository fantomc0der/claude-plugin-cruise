#!/usr/bin/env node
// Prepares blind judging: copies every run's diff under a random code, per task, and writes
// the code-to-run key beside the pack directory, where a judge given only the pack cannot see it.
//
//   node bench/judge-pack.mjs --runs <dir> --out <dir> [--tasks a,b] [--labels bare,hint,cruise]
//
// Produces <out>/<task>/request.md, <out>/<task>/<code>.patch and <out>.key.json.
import { randomInt } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const arg = name => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const runs = resolve(arg('runs'))
const out = resolve(arg('out'))
const tasks = arg('tasks')?.split(',')
const labels = arg('labels')?.split(',')
const key = {}

for (const task of readdirSync(runs)) {
  if (tasks && !tasks.includes(task)) continue
  const cells = readdirSync(join(runs, task)).filter(c => existsSync(join(runs, task, c, 'result.json')) && (!labels || labels.includes(c.replace(/-\d+$/, ''))))
  for (let i = cells.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[cells[i], cells[j]] = [cells[j], cells[i]]
  }
  mkdirSync(join(out, task), { recursive: true })
  copyFileSync(join(here, 'tasks', task, 'request.md'), join(out, task, 'request.md'))
  key[task] = {}
  cells.forEach((cell, i) => {
    const code = `S${String(i + 1).padStart(2, '0')}`
    const patch = readFileSync(join(runs, task, cell, 'diff.patch'), 'utf8')
    writeFileSync(join(out, task, `${code}.patch`), patch)
    key[task][code] = cell
  })
}
writeFileSync(`${out}.key.json`, JSON.stringify(key, null, 2) + '\n')
console.log(`packed ${Object.values(key).reduce((n, t) => n + Object.keys(t).length, 0)} diffs; key at ${out}.key.json`)
