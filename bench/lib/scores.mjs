#!/usr/bin/env node
// Decodes the judges' scores: one table per task, codes replaced by the runs they stand for.
//
//   node bench/bench.mjs scores --judged <dir> --key <file>
//
// <dir>/<task>.json is what a judge wrote by following bench/judge.md.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const arg = name => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
if (!arg('judged') || !arg('key')) {
  console.error('usage: node bench/bench.mjs scores --judged <dir> --key <file>')
  process.exit(2)
}
const judged = resolve(arg('judged'))
const key = JSON.parse(readFileSync(resolve(arg('key')), 'utf8'))
const row = cells => `| ${cells.join(' | ')} |`

for (const task of Object.keys(key)) {
  const file = join(judged, `${task}.json`)
  if (!existsSync(file)) continue
  const scores = JSON.parse(readFileSync(file, 'utf8'))
  const group = {}
  scores.ranking.forEach((codes, i) => codes.forEach(code => (group[code] = i + 1)))
  const rows = Object.entries(scores.solutions)
    .map(([code, s]) => ({ run: key[task][code], code, ...s }))
    .sort((a, b) => a.run.localeCompare(b.run))
  console.log(`### ${task}\n`)
  console.log(row(['Run', 'Correctness', 'Robustness', 'Tests', 'Fit', 'Clarity', 'Rank group', 'Defects']))
  console.log(row(Array(8).fill(':-')))
  for (const r of rows) {
    const defects = (r.defects ?? []).map(d => `${d.severity}${d.confirmed ? '' : ' (not reproduced)'}`).join(', ')
    console.log(row([r.run.replace(/-(\d+)$/, ' $1'), r.correctness, r.robustness, r.tests, r.fit, r.clarity, `${group[r.code]} of ${scores.ranking.length}`, defects || 'none']))
  }
  console.log('')
  for (const r of rows) for (const d of r.defects ?? []) console.log(`- ${r.run} ${d.severity}, ${d.file}:${d.line}: ${d.what}`)
  console.log('')
}
