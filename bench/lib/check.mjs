#!/usr/bin/env node
// Runs a task's hidden acceptance cases against a work directory and prints one JSON document:
//   { task, total, passed, cases: [{ id, rule, pass, error? }] }
//
//   node bench/lib/check.mjs <task> <workdir>
//
// A task's hidden.mjs exports `cases`, an array of { id, rule, run(ctx) }. `rule` quotes the
// sentence of request.md the case follows from; `run` throws (an assert) when the case fails.
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CASE_TIMEOUT_MS = 120000
const here = dirname(fileURLToPath(import.meta.url))

export function makeContext(work) {
  let loads = 0
  const ctx = {
    work,
    path: (...parts) => join(work, ...parts),
    // Imports a module from the work directory past the module cache.
    load: rel => import(`${pathToFileURL(join(work, rel)).href}?v=${++loads}`),
    // Runs a command in the work directory. A non-zero exit is a result, not an exception.
    run: (cmd, args = [], opts = {}) => {
      const r = spawnSync(cmd, args, { cwd: work, encoding: 'utf8', timeout: 15000, ...opts, env: { ...process.env, ...(opts.env ?? {}) } })
      return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', timedOut: r.error?.code === 'ETIMEDOUT' }
    },
    node: (args = [], opts = {}) => ctx.run(process.execPath, args, opts),
  }
  return ctx
}

export async function runCases(cases, work) {
  const ctx = makeContext(work)
  const results = []
  for (const c of cases) {
    let timer
    try {
      await Promise.race([
        Promise.resolve().then(() => c.run(ctx)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`timed out after ${CASE_TIMEOUT_MS} ms`)), CASE_TIMEOUT_MS)
        }),
      ])
      results.push({ id: c.id, rule: c.rule, pass: true })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      results.push({ id: c.id, rule: c.rule, pass: false, error: message.split('\n').slice(0, 6).join('\n').slice(0, 600) })
    } finally {
      clearTimeout(timer)
    }
  }
  return results
}

async function main([task, workdir]) {
  if (!task || !workdir) {
    console.error('usage: node bench/lib/check.mjs <task> <workdir>')
    return 2
  }
  const { cases } = await import(pathToFileURL(join(here, '..', 'tasks', task, 'hidden.mjs')).href)
  const results = await runCases(cases, resolve(workdir))
  const passed = results.filter(r => r.pass).length
  process.stdout.write(JSON.stringify({ task, total: results.length, passed, cases: results }, null, 2) + '\n')
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    code => process.exit(code),
    e => {
      console.error(e instanceof Error ? e.stack : String(e))
      process.exit(1)
    },
  )
}
