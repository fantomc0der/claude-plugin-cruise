#!/usr/bin/env node
// One benchmark run: copy a task's fixture into a fresh git repository outside this checkout,
// run one arm headless against it, then measure what it left behind. bench.mjs calls this once
// per cell; see bench/README.md.
//
//   node bench/lib/run.mjs --task <name> --arm bare|hint|cruise|omc --rep <n> --runs <dir>
//                      [--plugin <dir>] [--label <name>] [--model <id>] [--budget <usd>] [--turns <n>]
//
// Writes <runs>/<task>/<label>-<rep>/: work/ (the project), transcript.jsonl (stream-json),
// diff.patch, hidden.json, report.md, result.json.
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export const AUTONOMY = 'Work autonomously until this is finished. Nobody is available to answer questions, so make reasonable decisions yourself.'
export const HINT = 'Plan before you code, write tests for the new behaviour and run them, and review your own diff for bugs and security problems before you finish.'

const ARMS = {
  bare: { prompt: request => `${request}\n\n${AUTONOMY}` },
  hint: { prompt: request => `${request}\n\n${HINT}\n\n${AUTONOMY}` },
  cruise: { prompt: request => `/cruise:cruise ${request}\n\n${AUTONOMY}`, plugin: true },
  // The env keeps oh-my-claudecode from calling the npm registry or any notification hook,
  // and moves its global state under the run directory.
  omc: { prompt: request => `/oh-my-claudecode:autopilot ${request}\n\n${AUTONOMY}`, plugin: true, mcp: true, env: runDir => ({ OMC_NOTIFY: '0', OMC_UPDATE_REGISTRY_BASE: 'http://127.0.0.1:9', OMC_HOME: join(runDir, 'omc-home') }) },
}

const TOOLS = 'Bash,PowerShell,Read,Edit,Write,Glob,Grep,Agent,Task,Skill,TodoWrite,TaskCreate,TaskUpdate,TaskList,TaskGet,TaskOutput,TaskStop,mcp__t,mcp__plugin_oh-my-claudecode_t'
const RUN_TIMEOUT_MS = 60 * 60 * 1000
// Artifacts of the orchestration itself, kept out of the measured diff and the judges' view.
const ARTIFACTS = ['.cruise/', '.omc/', '.claude/', 'node_modules/']

function options(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument ${argv[i]}`)
    out[argv[i].slice(2)] = argv[i + 1]
  }
  return out
}

const sh = (cmd, args, cwd, extra = {}) => spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...extra })

function git(cwd, ...args) {
  const r = sh('git', args, cwd)
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr || r.stdout}`)
  return r.stdout
}

// The child must not inherit this session's identity or effort, and runs without the user's
// CLAUDE.md files or auto-memory so every arm sees the same instructions on any machine.
function childEnv(extra = {}) {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^(CLAUDE|ANTHROPIC_MODEL|CRUISE_|OMC_)/i.test(k)) env[k] = v
  env.DISABLE_AUTOUPDATER = '1'
  env.CLAUDE_CODE_DISABLE_CLAUDE_MDS = '1'
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  return { ...env, ...extra }
}

function runClaude({ args, cwd, env, prompt, transcript, stderrLog }) {
  return new Promise(resolvePromise => {
    const child = spawn('claude', args, { cwd, env: childEnv(env), stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdout.pipe(createWriteStream(transcript))
    child.stderr.pipe(createWriteStream(stderrLog))
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, RUN_TIMEOUT_MS)
    child.on('error', e => {
      clearTimeout(timer)
      resolvePromise({ code: null, timedOut, error: String(e) })
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolvePromise({ code, timedOut })
    })
    child.stdin.end(prompt)
  })
}

function parseTranscript(path) {
  const events = []
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      // A partial last line when the run was killed.
    }
  }
  return events
}

// What the stream says about how the work was done: tool calls by the lead and by its
// subagents, the lead's API turns, cruise CLI calls, and each subagent spawn.
export function toolStats(events) {
  const lead = {}
  const sub = {}
  const leadTurns = new Set()
  const spawns = new Map()
  let cruiseCalls = 0
  let cruiseOnlyTurns = 0
  for (const ev of events) {
    if (ev.type === 'assistant' && ev.message?.content) {
      const isLead = !ev.parent_tool_use_id
      if (isLead && ev.message.id) leadTurns.add(ev.message.id)
      for (const block of ev.message.content) {
        if (block.type !== 'tool_use') continue
        const bucket = isLead ? lead : sub
        bucket[block.name] = (bucket[block.name] ?? 0) + 1
        if (isLead && block.name === 'Bash') {
          const cmd = String(block.input?.command ?? '')
          const parts = cmd.split(/&&|;|\n/).map(s => s.trim()).filter(Boolean)
          const cruise = parts.filter(p => /^cruise\b/.test(p)).length
          cruiseCalls += cruise
          if (cruise > 0 && cruise === parts.length) cruiseOnlyTurns += 1
        }
        if (block.name === 'Agent' || block.name === 'Task') {
          spawns.set(block.id, { type: block.input?.subagent_type ?? 'general-purpose', model: block.input?.model ?? null, by: isLead ? 'lead' : 'subagent', prompt_chars: String(block.input?.prompt ?? '').length })
        }
      }
    }
    // Subagents run in the background: the spawn's tool result only says it launched, and
    // the reply with its usage arrives later as a task notification.
    if (ev.type === 'user' && Array.isArray(ev.message?.content)) {
      for (const block of ev.message.content) {
        if (block.type !== 'tool_result' || !spawns.has(block.tool_use_id)) continue
        const r = ev.tool_use_result
        const s = spawns.get(block.tool_use_id)
        if (r?.resolvedModel) s.model = r.resolvedModel
        if (r && r.isAsync === false) {
          s.total_tokens = r.totalTokens ?? null
          s.tool_uses = r.totalToolUseCount ?? null
          s.duration_ms = r.totalDurationMs ?? null
        }
      }
    }
    if (ev.type === 'system' && ev.subtype === 'task_notification' && spawns.has(ev.tool_use_id)) {
      const s = spawns.get(ev.tool_use_id)
      s.status = ev.status
      s.total_tokens = ev.usage?.total_tokens ?? null
      s.tool_uses = ev.usage?.tool_uses ?? null
      s.duration_ms = ev.usage?.duration_ms ?? null
      s.reply_chars = String(ev.summary ?? '').length
    }
  }
  return { lead, sub, lead_api_turns: leadTurns.size, cruise_cli_calls: cruiseCalls, cruise_only_bash_calls: cruiseOnlyTurns, spawns: [...spawns.values()] }
}

function measureDiff(work) {
  appendFileSync(join(work, '.git', 'info', 'exclude'), `\n${ARTIFACTS.join('\n')}\n`)
  const commits = Number(git(work, 'rev-list', '--count', 'bench-base..HEAD').trim())
  git(work, 'add', '-A')
  const numstat = git(work, 'diff', '--cached', '--numstat', 'bench-base').trim().split('\n').filter(Boolean)
  const changed = numstat.map(l => {
    const [ins, del, file] = l.split('\t')
    return { file, insertions: Number(ins) || 0, deletions: Number(del) || 0 }
  })
  return {
    commits,
    files: changed.length,
    insertions: changed.reduce((n, c) => n + c.insertions, 0),
    deletions: changed.reduce((n, c) => n + c.deletions, 0),
    changed,
    patch: git(work, 'diff', '--cached', 'bench-base'),
  }
}

function ownTests(work, command) {
  if (!command || !existsSync(join(work, 'package.json'))) return { ran: false }
  const r = sh(command, [], work, { shell: true, timeout: 180000 })
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
  const count = name => {
    const m = new RegExp(`^(?:#|ℹ) ${name} (\\d+)`, 'm').exec(out)
    return m ? Number(m[1]) : null
  }
  return { ran: true, exit: r.status, tests: count('tests'), pass: count('pass'), fail: count('fail') }
}

function dependencies(work) {
  try {
    const pkg = JSON.parse(readFileSync(join(work, 'package.json'), 'utf8'))
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length
  } catch {
    return 0
  }
}

function cruiseState(work) {
  try {
    const run = JSON.parse(readFileSync(join(work, '.cruise', 'run.json'), 'utf8'))
    const log = readFileSync(join(work, '.cruise', 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
    const count = ev => log.filter(e => e.ev === ev).length
    return { status: run.status, phase: run.phase, tasks: run.tasks.length, verify_cycles: run.verify.cycles, review_rounds: run.review.rounds, nudges: count('nudge'), forced: count('force'), pauses: count('pause') }
  } catch {
    return null
  }
}

async function main(argv) {
  const opt = options(argv)
  const { task, arm } = opt
  const rep = Number(opt.rep ?? 1)
  const label = opt.label ?? arm
  const model = opt.model ?? 'claude-opus-5-5'
  const spec = ARMS[arm]
  if (!task || !spec || !opt.runs) throw new Error('usage: node bench/lib/run.mjs --task <name> --arm bare|hint|cruise|omc --rep <n> --runs <dir> [--plugin <dir>] [--label <name>] [--model <id>] [--budget <usd>] [--turns <n>]')
  if (spec.plugin && !opt.plugin) throw new Error(`arm ${arm} needs --plugin <dir>`)

  const taskDir = join(here, '..', 'tasks', task)
  const meta = JSON.parse(readFileSync(join(taskDir, 'task.json'), 'utf8'))
  const request = readFileSync(join(taskDir, 'request.md'), 'utf8').replace(/\r\n/g, '\n').trim()
  const runDir = resolve(opt.runs, task, `${label}-${rep}`)
  const work = join(runDir, 'work')
  if (existsSync(runDir)) throw new Error(`${runDir} exists; remove it or pick another --rep`)
  mkdirSync(work, { recursive: true })
  cpSync(join(taskDir, 'fixture'), work, { recursive: true })
  git(work, 'init', '-q', '-b', 'main')
  git(work, 'config', 'user.name', 'bench')
  git(work, 'config', 'user.email', 'bench@example.invalid')
  git(work, 'config', 'core.autocrlf', 'false')
  git(work, 'add', '-A')
  git(work, 'commit', '-q', '-m', 'base')
  git(work, 'tag', 'bench-base')

  const sessionId = randomUUID()
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--session-id', sessionId, '--setting-sources', 'project', '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--allowedTools', TOOLS, '--max-budget-usd', String(opt.budget ?? 10), '--max-turns', String(opt.turns ?? 200)]
  if (spec.plugin) args.push('--plugin-dir', resolve(opt.plugin))
  if (spec.mcp) {
    const mcp = readFileSync(join(resolve(opt.plugin), '.mcp.json'), 'utf8').replaceAll('${CLAUDE_PLUGIN_ROOT}', resolve(opt.plugin).replace(/\\/g, '/'))
    writeFileSync(join(runDir, 'mcp.json'), mcp)
    args.push('--mcp-config', join(runDir, 'mcp.json'))
  }

  const startedAt = new Date().toISOString()
  const exit = await runClaude({ args, cwd: work, env: spec.env?.(runDir), prompt: spec.prompt(request), transcript: join(runDir, 'transcript.jsonl'), stderrLog: join(runDir, 'stderr.log') })

  const endedAt = new Date().toISOString()
  const events = parseTranscript(join(runDir, 'transcript.jsonl'))
  const init = events.find(e => e.type === 'system' && e.subtype === 'init') ?? {}
  // A session that waits on background subagents emits one result per segment. Cost and
  // model usage are cumulative, so the last one is the total; turns are per segment.
  const segments = events.filter(e => e.type === 'result')
  const final = segments[segments.length - 1] ?? {}
  writeFileSync(join(runDir, 'report.md'), String(final.result ?? ''))
  const stats = toolStats(events)
  const diff = measureDiff(work)
  writeFileSync(join(runDir, 'diff.patch'), diff.patch)
  delete diff.patch

  const check = sh(process.execPath, [join(here, 'check.mjs'), task, work], here, { timeout: 600000 })
  let hidden = { total: 0, passed: 0, cases: [], error: (check.stderr || 'no output').slice(0, 400) }
  try {
    hidden = JSON.parse(check.stdout)
  } catch {
    // Keep the error record.
  }
  writeFileSync(join(runDir, 'hidden.json'), JSON.stringify(hidden, null, 2) + '\n')

  const result = {
    task,
    arm,
    label,
    rep,
    model,
    session_id: sessionId,
    started_at: startedAt,
    claude_code_version: init.claude_code_version ?? null,
    exit,
    finished: final.subtype === 'success' && !final.is_error,
    subtype: final.subtype ?? null,
    terminal_reason: final.terminal_reason ?? null,
    cost_usd: final.total_cost_usd ?? null,
    duration_ms: Date.parse(endedAt) - Date.parse(startedAt),
    duration_api_ms: final.duration_api_ms ?? null,
    num_turns: segments.reduce((n, r) => n + (r.num_turns ?? 0), 0),
    segments: segments.length,
    model_usage: final.modelUsage ?? null,
    subagent_stats: final.subagent_stats ? { spawned: final.subagent_stats.spawned, by_type: final.subagent_stats.by_type } : null,
    permission_denials: (final.permission_denials ?? []).map(d => ({ tool: d.tool_name, input: JSON.stringify(d.tool_input ?? {}).slice(0, 200) })),
    init: { model: init.model, plugins: (init.plugins ?? []).map(p => p.name ?? p), mcp_servers: (init.mcp_servers ?? []).map(s => s.name ?? s), tools: (init.tools ?? []).length, skills: (init.skills ?? []).length, agents: init.agents ?? [] },
    ...stats,
    diff,
    dependencies: dependencies(work),
    hidden: { passed: hidden.passed, total: hidden.total, failed: hidden.cases.filter(c => !c.pass).map(c => c.id) },
    own_tests: ownTests(work, meta.ownTests),
    cruise: cruiseState(work),
  }
  writeFileSync(join(runDir, 'result.json'), JSON.stringify(result, null, 2) + '\n')
  console.log(`${task} ${label}-${rep}: $${(result.cost_usd ?? 0).toFixed(2)} · ${result.num_turns} turns · ${Math.round((result.duration_ms ?? 0) / 1000)}s · hidden ${result.hidden.passed}/${result.hidden.total} · own tests ${result.own_tests.ran ? (result.own_tests.exit === 0 ? 'pass' : 'FAIL') : 'none'} · ${result.subtype}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  })
}
