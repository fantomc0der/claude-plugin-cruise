#!/usr/bin/env node
// The benchmark's front door. See bench/README.md; the /bench skill drives this.
//
//   node bench/bench.mjs run [--tasks a,b] [--arms bare,cruise,cruise@main] [--reps <n>] [--model <id>]
//                            [--out <dir>] [--concurrency <n>] [--budget <usd>] [--omc <dir>] [--dry-run]
//   node bench/bench.mjs gate [<task>...]
//   node bench/bench.mjs report [--runs <dir>] [--data <file>] [--save <file>]
//   node bench/bench.mjs rescore --runs <dir>
//   node bench/bench.mjs pack --runs <dir> --out <dir> [--tasks a,b] [--labels a,b]
//   node bench/bench.mjs scores --judged <dir> --key <file>
//
// `run` plans one cell per task, arm and repetition, prices it from bench/results/runs.json,
// checks the tasks, snapshots the plugin, runs the cells and prints the report. Arms: bare,
// hint, cruise (this working tree), cruise@<ref> (that git ref), omc (needs --omc <clone>).
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, '..')
const lib = name => join(here, 'lib', `${name}.mjs`)
const PASS_THROUGH = ['gate', 'report', 'rescore', 'pack', 'scores']
// What a session needs to load cruise as a plugin; bench/ is left out so no run can read the hidden cases.
const PLUGIN_PATHS = ['.claude-plugin', 'agents', 'bin', 'hooks', 'skills', 'src', 'package.json']
const DEFAULT_MODEL = 'claude-opus-5-5'
const USAGE = `usage: node bench/bench.mjs run [--tasks a,b] [--arms bare,hint,cruise,cruise@<ref>,omc] [--reps <n>] [--model <id>]
                                 [--out <dir>] [--concurrency <n>] [--budget <usd>] [--omc <dir>] [--dry-run]
       node bench/bench.mjs gate [<task>...]
       node bench/bench.mjs report [--runs <dir>] [--data <file>] [--save <file>]
       node bench/bench.mjs rescore --runs <dir>
       node bench/bench.mjs pack --runs <dir> --out <dir> [--tasks a,b] [--labels a,b]
       node bench/bench.mjs scores --judged <dir> --key <file>`

function options(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`bad argument ${argv[i]}`)
    const name = argv[i].slice(2)
    if (name === 'dry-run') out.dryRun = true
    else if (argv[i + 1] === undefined) throw new Error(`--${name} needs a value`)
    else out[name] = argv[++i]
  }
  return out
}

export function plan(opt, allTasks) {
  const tasks = opt.tasks ? opt.tasks.split(',') : allTasks
  for (const t of tasks) if (!allTasks.includes(t)) throw new Error(`no task ${t}; there is ${allTasks.join(', ')}`)
  const reps = Number(opt.reps ?? 1)
  if (!Number.isInteger(reps) || reps < 1) throw new Error('--reps must be a positive integer')
  const cells = []
  for (const name of (opt.arms ?? 'bare,cruise').split(',')) {
    const [arm, ref] = name.split('@')
    if (!['bare', 'hint', 'cruise', 'omc'].includes(arm) || (ref !== undefined && arm !== 'cruise') || ref === '') throw new Error(`no arm ${name}; there is bare, hint, cruise, cruise@<ref>, omc`)
    if (arm === 'omc' && !opt.omc) throw new Error('arm omc needs --omc <a clone of oh-my-claudecode>')
    const label = ref ? `cruise-${ref.replace(/[^A-Za-z0-9.]+/g, '-')}` : arm
    for (const task of tasks) for (let rep = 1; rep <= reps; rep++) cells.push({ task, arm, ref: ref ?? null, label, rep })
  }
  return cells
}

// The mean cost of the arm's most recently run variant on the task with this model in the
// saved runs, or with the default model when this one was never run.
export function estimate(cell, model, baseline) {
  const pick = m => {
    const rows = baseline.filter(r => r.task === cell.task && r.arm === cell.arm && r.model === m && r.cost_usd != null)
    if (!rows.length) return null
    const latest = rows.reduce((a, b) => (b.started_at > a.started_at ? b : a)).label
    const costs = rows.filter(r => r.label === latest).map(r => r.cost_usd)
    return costs.reduce((a, b) => a + b, 0) / costs.length
  }
  const own = pick(model)
  if (own != null) return { usd: own, from: model }
  const other = pick(DEFAULT_MODEL)
  return other != null ? { usd: other, from: DEFAULT_MODEL } : { usd: null, from: null }
}

function insideGitRepo(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) return d
    if (dirname(d) === d) return null
  }
}

function git(...args) {
  const r = spawnSync('git', args, { cwd: repo, maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

export function snapshot(ref, dest) {
  if (existsSync(dest)) return
  if (!ref) {
    for (const p of PLUGIN_PATHS) cpSync(join(repo, p), join(dest, p), { recursive: true })
    return
  }
  for (const line of git('ls-tree', '-r', ref, '--', ...PLUGIN_PATHS).toString().split('\n').filter(Boolean)) {
    const [meta, file] = line.split('\t')
    const [mode] = meta.split(' ')
    mkdirSync(dirname(join(dest, file)), { recursive: true })
    // --filters gives the file as a checkout would write it, line endings included.
    writeFileSync(join(dest, file), git('cat-file', '--filters', `${ref}:${file}`))
    if (mode === '100755') chmodSync(join(dest, file), 0o755)
  }
}

function runCell(cell, opt, runs, plugins) {
  const args = [lib('run'), '--task', cell.task, '--arm', cell.arm, '--label', cell.label, '--rep', String(cell.rep), '--runs', runs, '--model', opt.model ?? DEFAULT_MODEL]
  if (opt.budget) args.push('--budget', opt.budget)
  if (cell.arm === 'cruise') args.push('--plugin', join(plugins, cell.label))
  if (cell.arm === 'omc') args.push('--plugin', resolve(opt.omc))
  return new Promise(done => {
    const child = spawn(process.execPath, args, { stdio: 'inherit' })
    child.on('error', () => done(false))
    child.on('close', code => done(code === 0))
  })
}

async function run(argv) {
  const opt = options(argv)
  const allTasks = readdirSync(join(here, 'tasks'))
  const cells = plan(opt, allTasks)
  const model = opt.model ?? DEFAULT_MODEL
  const baseline = JSON.parse(readFileSync(join(here, 'results', 'runs.json'), 'utf8'))
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
  const out = resolve(opt.out ?? join(tmpdir(), 'cruise-bench', stamp))
  const runs = join(out, 'runs')
  const plugins = join(out, 'plugins')
  const done = c => existsSync(join(runs, c.task, `${c.label}-${c.rep}`, 'result.json'))

  let total = 0
  const unknown = []
  console.log(`${cells.length} runs, lead ${model}, output in ${out}\n`)
  for (const c of cells) {
    const e = estimate(c, model, baseline)
    const name = `${c.task} ${c.label}-${c.rep}`
    if (done(c)) {
      console.log(`  ${name}: already done`)
    } else if (e.usd == null) {
      unknown.push(name)
      console.log(`  ${name}: no earlier run to price it from`)
    } else {
      total += e.usd
      console.log(`  ${name}: about $${e.usd.toFixed(2)}${e.from === model ? '' : ` (the figure for ${e.from})`}`)
    }
  }
  console.log(`\nEstimate: about $${total.toFixed(2)}${unknown.length ? `, plus ${unknown.length} run(s) with no figure` : ''}. Each run is capped at $${opt.budget ?? 10}.`)
  if (opt.dryRun) return 0

  const parent = insideGitRepo(out)
  if (parent) throw new Error(`--out is inside the git repository at ${parent}; a run there could read this checkout. Pick a directory outside any repository.`)
  const gate = spawnSync(process.execPath, [lib('gate'), ...new Set(cells.map(c => c.task))], { stdio: 'inherit' })
  if (gate.status !== 0) throw new Error('a task failed its gate; nothing was run')
  for (const c of cells) if (c.arm === 'cruise') snapshot(c.ref, join(plugins, c.label))

  const queue = cells.filter(c => !done(c))
  for (const c of queue) {
    const dir = join(runs, c.task, `${c.label}-${c.rep}`)
    if (existsSync(dir)) renameSync(dir, `${dir}.partial-${Date.now()}`)
  }
  let failed = 0
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) if (!(await runCell(c, opt, runs, plugins))) failed += 1
  }
  await Promise.all(Array.from({ length: Math.max(1, Number(opt.concurrency ?? 3)) }, worker))

  console.log('')
  spawnSync(process.execPath, [lib('report'), '--runs', runs], { stdio: 'inherit' })
  console.log(`runs: ${runs}`)
  if (failed) console.log(`${failed} run(s) did not finish; the same command with --out ${out} runs them again`)
  return failed ? 1 : 0
}

async function main([command, ...rest]) {
  if (command === 'run') return run(rest)
  if (PASS_THROUGH.includes(command)) return spawnSync(process.execPath, [lib(command), ...rest], { stdio: 'inherit' }).status ?? 1
  console.error(USAGE)
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    code => process.exit(code),
    e => {
      console.error(e instanceof Error ? e.message : String(e))
      process.exit(1)
    },
  )
}
