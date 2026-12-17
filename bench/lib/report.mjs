#!/usr/bin/env node
// Collects every result.json under a runs directory into markdown tables on stdout, and with
// --save <dir> copies each run's result.json and hidden.json there as <task>/<label>-<rep>.*.json.
//
//   node bench/report.mjs --runs <dir> [--save <dir>]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const argv = process.argv.slice(2)
const arg = name => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const runs = resolve(arg('runs') ?? '.')
const save = arg('save') ? resolve(arg('save')) : null

const results = []
for (const task of readdirSync(runs)) {
  const taskDir = join(runs, task)
  let cells
  try {
    cells = readdirSync(taskDir)
  } catch {
    continue
  }
  for (const cell of cells) {
    const file = join(taskDir, cell, 'result.json')
    if (!existsSync(file)) continue
    results.push(JSON.parse(readFileSync(file, 'utf8')))
    if (save) {
      mkdirSync(join(save, task), { recursive: true })
      copyFileSync(file, join(save, task, `${cell}.result.json`))
      copyFileSync(join(taskDir, cell, 'hidden.json'), join(save, task, `${cell}.hidden.json`))
    }
  }
}

const k = n => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
const sum = (r, field) => Object.values(r.model_usage ?? {}).reduce((n, m) => n + (m[field] ?? 0), 0)
const models = r =>
  Object.entries(r.model_usage ?? {})
    .map(([name, m]) => `${name.replace(/^claude-/, '')} $${m.costUSD.toFixed(2)}`)
    .join(', ')
const row = cells => `| ${cells.join(' | ')} |`
const order = ['bare', 'hint', 'cruise', 'cruise-v2', 'cruise-v3', 'omc', 'bare-sonnet', 'cruise-v2-sonnet', 'bare-haiku', 'cruise-haiku', 'cruise-v2-haiku']
const rank = r => {
  const i = order.indexOf(r.label)
  return i < 0 ? order.length : i
}
const tasks = [...new Set(results.map(r => r.task))].sort()

for (const task of tasks) {
  const rows = results.filter(r => r.task === task).sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label) || a.rep - b.rep)
  console.log(`### ${task}\n`)
  console.log(row(['Run', 'Hidden', 'Own tests', 'Cost', 'Turns', 'Time', 'Output', 'Cache read', 'Cache write', 'Diff', 'Ended']))
  console.log(row(Array(11).fill(':-')))
  for (const r of rows) {
    const own = r.own_tests?.ran ? `${r.own_tests.pass ?? '?'}/${r.own_tests.tests ?? '?'}${r.own_tests.exit === 0 ? '' : ' (failing)'}` : 'none'
    console.log(
      row([
        `${r.label} ${r.rep}`,
        `${r.hidden.passed}/${r.hidden.total}`,
        own,
        `$${(r.cost_usd ?? 0).toFixed(2)}`,
        r.num_turns ?? '?',
        `${Math.round((r.duration_ms ?? 0) / 1000)} s`,
        k(sum(r, 'outputTokens')),
        k(sum(r, 'cacheReadInputTokens')),
        k(sum(r, 'cacheCreationInputTokens')),
        `${r.diff.files} files, +${r.diff.insertions} −${r.diff.deletions}${r.diff.commits ? `, ${r.diff.commits} commit(s)` : ''}`,
        r.finished ? 'on its own' : `${r.subtype ?? 'killed'}`,
      ]),
    )
  }
  console.log('')
  for (const r of rows.filter(r => r.hidden.failed.length)) console.log(`- ${r.label} ${r.rep} missed: ${r.hidden.failed.join(', ')}`)
  console.log('')
  console.log(row(['Run', 'Cost by model', 'Lead turns', 'Subagents', 'cruise CLI calls', 'Verify', 'Review', 'Nudges', 'Denials']))
  console.log(row(Array(9).fill(':-')))
  for (const r of rows) {
    const spawns = (r.spawns ?? []).map(s => `${s.type.replace(/^cruise:|^oh-my-claudecode:/, '')}${s.total_tokens ? ` ${k(s.total_tokens)}` : ''}`).join(', ')
    console.log(row([`${r.label} ${r.rep}`, models(r), r.lead_api_turns, spawns || 'none', r.cruise_cli_calls || '', r.cruise ? r.cruise.verify_cycles : '', r.cruise ? r.cruise.review_rounds : '', r.cruise ? r.cruise.nudges : '', r.permission_denials.length || '']))
  }
  console.log('')
}
