#!/usr/bin/env node
// Cuts and publishes a release.
//
//   node scripts/release.mjs <major|minor|patch|x.y.z> [--dry-run] [--local] [--date YYYY-MM-DD]
//   node scripts/release.mjs publish
//
// The first form, run on an up-to-date main, bumps the version in every manifest, moves
// changelog/unreleased.md into changelog/<version>.md, opens the release pull request, turns
// on auto-merge, waits for it to land, and waits for the Release workflow to publish. Run
// again with the same argument after an interruption, it picks up where that run stopped: an
// open release pull request is waited on, and a version that merged without being published
// is published before anything new is cut. --local only writes the files. `publish` is what the Release workflow runs on main: it creates the tag
// and the GitHub release for the manifests' version when that version has a changelog file
// and no release yet.
//
// Pure helpers are exported for the unit tests; the command runs only when executed directly.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const PLUGIN = '.claude-plugin/plugin.json'
export const PACKAGE = 'package.json'
export const LOCK = 'package-lock.json'
export const INDEX = 'CHANGELOG.md'
export const CHANGELOG_DIR = 'changelog'
export const UNRELEASED = `${CHANGELOG_DIR}/unreleased.md`
export const UNRELEASED_EMPTY = '# Unreleased\n'
export const releaseFile = version => `${CHANGELOG_DIR}/${version}.md`

const VERSION_RE = /^\d+\.\d+\.\d+$/
const POLL_MS = 10_000
const MERGE_TIMEOUT_MS = 30 * 60_000
const PUBLISH_TIMEOUT_MS = 5 * 60_000
const FAILED = ['ACTION_REQUIRED', 'CANCELLED', 'FAILURE', 'STARTUP_FAILURE', 'TIMED_OUT']

export function compareVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
  return 0
}

// The versions that have a file in the changelog directory, newest first.
export function releasedVersions(files) {
  return files
    .map(f => /^(\d+\.\d+\.\d+)\.md$/.exec(f)?.[1])
    .filter(Boolean)
    .sort((a, b) => compareVersions(b, a))
}

// `allowCurrent` lets the manifests' own version be released as is: the first release,
// where the manifests already say 0.1.0 and no changelog file exists for it yet.
export function bump(current, spec, { allowCurrent = false } = {}) {
  if (!VERSION_RE.test(current)) throw new Error(`current version '${current}' is not x.y.z`)
  const [major, minor, patch] = current.split('.').map(Number)
  switch (spec) {
    case 'major':
      return `${major + 1}.0.0`
    case 'minor':
      return `${major}.${minor + 1}.0`
    case 'patch':
      return `${major}.${minor}.${patch + 1}`
    default: {
      if (!VERSION_RE.test(spec)) throw new Error(`'${spec}' is not major, minor, patch, or x.y.z`)
      const delta = compareVersions(spec, current)
      if (delta < 0) throw new Error(`${spec} is below the current version ${current}`)
      if (delta === 0 && !allowCurrent) throw new Error(`${spec} is already released; pick a version above it`)
      return spec
    }
  }
}

// Replaces the first `count` occurrences of the version field so the file's own formatting survives.
export function setVersion(text, current, next, count = 1) {
  const needle = `"version": "${current}"`
  let out = text
  for (let i = 0; i < count; i++) {
    const at = out.indexOf(needle)
    if (at < 0) throw new Error(`expected ${count} "version": "${current}" field(s), found ${i}`)
    out = out.slice(0, at) + `"version": "${next}"` + out.slice(at + needle.length)
  }
  return out
}

const isEntry = line => /^\s*[-*]\s+\S/.test(line)

export const hasEntries = text => text.split('\n').some(isEntry)

// A changelog file without its title line and the blank lines around the rest.
export function body(text) {
  const lines = text.replace(/\r/g, '').split('\n')
  if (/^# /.test(lines[0] ?? '')) lines.shift()
  while (lines.length && lines[0].trim() === '') lines.shift()
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
  return lines.join('\n')
}

// The file a release is published from: the unreleased entries under a dated title.
export function cutUnreleased(unreleased, version, date) {
  if (!hasEntries(unreleased)) throw new Error(`${UNRELEASED} has no entries to release`)
  return `# ${version} - ${date}\n\n${body(unreleased)}\n`
}

// Lists the release in the index, above the releases already there.
export function addToIndex(index, version, date) {
  const line = `- [${version}](${releaseFile(version)}), ${date}`
  const lines = index.replace(/\r/g, '').split('\n')
  const first = lines.findIndex(l => /^- \[\d+\.\d+\.\d+\]/.test(l))
  if (first >= 0) {
    lines.splice(first, 0, line)
    return lines.join('\n')
  }
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
  return [...lines, '', line, ''].join('\n')
}

export const indexLists = (index, version) => index.includes(`[${version}](${releaseFile(version)})`)

// Every file a release writes, as [path, text] pairs.
export function releaseChanges({ plugin, pkg, lock, unreleased, index }, current, next, date) {
  const changes = [
    [PLUGIN, setVersion(plugin, current, next)],
    [PACKAGE, setVersion(pkg, current, next)],
    [LOCK, setVersion(lock, current, next, 2)],
    [releaseFile(next), cutUnreleased(unreleased, next, date)],
    [UNRELEASED, UNRELEASED_EMPTY],
    [INDEX, addToIndex(index, next, date)],
  ]
  const parsed = JSON.parse(changes[2][1])
  if (parsed.version !== next || parsed.packages?.['']?.version !== next) throw new Error(`${LOCK} did not take the new version cleanly`)
  return changes
}

export function readState(dir = root) {
  const read = file => readFileSync(join(dir, file), 'utf8')
  const optional = file => (existsSync(join(dir, file)) ? read(file) : null)
  const files = existsSync(join(dir, CHANGELOG_DIR)) ? readdirSync(join(dir, CHANGELOG_DIR)) : []
  return { plugin: read(PLUGIN), pkg: read(PACKAGE), lock: optional(LOCK), unreleased: optional(UNRELEASED), index: optional(INDEX) ?? '', released: releasedVersions(files) }
}

const today = () => new Date().toISOString().slice(0, 10)

export function systemRuntime(dir = root) {
  return {
    dir,
    // npm is a .cmd shim on Windows, which only a shell can start.
    run: (command, args) => {
      const r = spawnSync(command, args, { cwd: dir, encoding: 'utf8', shell: command === 'npm' && process.platform === 'win32' })
      return { code: r.status ?? 1, stdout: (r.stdout ?? '').replace(/\r/g, '').trim(), stderr: (r.stderr ?? String(r.error ?? '')).trim() }
    },
    sleep: ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
    now: () => Date.now(),
    log: message => console.log(message),
  }
}

function must(rt, command, args) {
  const r = rt.run(command, args)
  if (r.code !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${r.stderr || r.stdout}`)
  return r.stdout
}

const json = (rt, command, args) => JSON.parse(must(rt, command, args))

function preflight(rt) {
  if (must(rt, 'git', ['status', '--porcelain'])) throw new Error('the working tree is not clean')
  if (must(rt, 'git', ['branch', '--show-current']) !== 'main') throw new Error('switch to main first')
  must(rt, 'gh', ['auth', 'status'])
  must(rt, 'git', ['fetch', 'origin', 'main', '--tags'])
  if (must(rt, 'git', ['rev-list', '--left-right', '--count', 'origin/main...HEAD']) !== '0\t0') throw new Error('main must match origin/main')
}

function publishedRelease(rt, tag) {
  const r = rt.run('gh', ['release', 'view', tag, '--json', 'url,isDraft'])
  if (r.code !== 0) return null
  const release = JSON.parse(r.stdout)
  return release.isDraft ? null : release.url
}

function openPullRequest(rt, branch) {
  return json(rt, 'gh', ['pr', 'list', '--base', 'main', '--head', branch, '--state', 'open', '--json', 'url'])[0]?.url ?? null
}

// Branch, write, check, commit, push, open the pull request. Anything that fails before the
// pull request exists is undone, so the next run starts from a clean main.
function prepare(rt, { current, next, date, branch, tag }) {
  if (must(rt, 'git', ['tag', '--list', tag])) throw new Error(`tag ${tag} already exists`)
  if (must(rt, 'git', ['branch', '--list', branch])) throw new Error(`local branch ${branch} already exists; delete it first`)
  if (must(rt, 'git', ['ls-remote', '--heads', 'origin', branch])) throw new Error(`origin/${branch} already exists without an open pull request; delete it first`)
  const state = readState(rt.dir)
  const changes = releaseChanges(state, current, next, date)
  must(rt, 'git', ['switch', '-c', branch])
  let committed = false
  let pushed = false
  try {
    for (const [file, text] of changes) writeFileSync(join(rt.dir, file), text)
    must(rt, process.execPath, ['scripts/check-release.mjs'])
    must(rt, 'npm', ['test'])
    must(rt, 'git', ['add', ...changes.map(([file]) => file)])
    must(rt, 'git', ['commit', '-m', `chore: release ${tag}`])
    committed = true
    must(rt, 'git', ['push', '-u', 'origin', branch])
    pushed = true
    const notes = body(changes[3][1])
    const url = must(rt, 'gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', `chore: release ${tag}`, '--body', `Releases ${tag}. Merging this publishes it: the Release workflow tags the merge commit and creates the GitHub release from \`${releaseFile(next)}\`.\n\n${notes}`])
    rt.log(`opened ${url}`)
    return url
  } catch (e) {
    if (!committed) {
      rmSync(join(rt.dir, releaseFile(next)), { force: true })
      rt.run('git', ['restore', '--staged', '--worktree', '--', PLUGIN, PACKAGE, LOCK, UNRELEASED, INDEX])
    }
    rt.run('git', ['switch', 'main'])
    rt.run('git', ['branch', '-D', branch])
    if (pushed) rt.run('git', ['push', 'origin', '--delete', branch])
    throw e
  }
}

function merge(rt, url, extra = []) {
  const head = json(rt, 'gh', ['pr', 'view', url, '--json', 'headRefOid']).headRefOid
  return rt.run('gh', ['pr', 'merge', url, '--squash', '--delete-branch', '--match-head-commit', head, ...extra])
}

// Turns on auto-merge and polls until the pull request lands. Where auto-merge is not
// available, merges as soon as GitHub reports nothing in the way.
function waitForMerge(rt, url) {
  const auto = merge(rt, url, ['--auto'])
  rt.log(auto.code === 0 ? 'auto-merge is on; waiting for the checks' : 'auto-merge is not available; waiting for the checks to merge directly')
  const deadline = rt.now() + MERGE_TIMEOUT_MS
  let last = ''
  for (;;) {
    const view = rt.run('gh', ['pr', 'view', url, '--json', 'state,mergeStateStatus,statusCheckRollup'])
    if (view.code === 0) {
      const pr = JSON.parse(view.stdout)
      if (pr.state === 'MERGED') return
      if (pr.state === 'CLOSED') throw new Error(`${url} was closed without merging`)
      if (pr.mergeStateStatus === 'DIRTY') throw new Error(`${url} has merge conflicts`)
      const failed = (pr.statusCheckRollup ?? []).find(c => c.status === 'COMPLETED' && FAILED.includes(c.conclusion))
      if (failed) throw new Error(`check "${failed.name}" ended ${failed.conclusion} on ${url}`)
      if (pr.mergeStateStatus !== last) rt.log(`pull request is ${pr.mergeStateStatus}`)
      last = pr.mergeStateStatus
      if (pr.mergeStateStatus === 'BEHIND') rt.run('gh', ['pr', 'update-branch', url])
      if (pr.mergeStateStatus === 'CLEAN' && auto.code !== 0) merge(rt, url)
    }
    if (rt.now() > deadline) throw new Error(`${url} did not merge within ${MERGE_TIMEOUT_MS / 60_000} minutes; run the same command again to keep waiting`)
    rt.sleep(POLL_MS)
  }
}

function syncMain(rt, branch) {
  must(rt, 'git', ['switch', 'main'])
  must(rt, 'git', ['pull', '--ff-only', 'origin', 'main'])
  if (must(rt, 'git', ['branch', '--list', branch])) must(rt, 'git', ['branch', '-D', branch])
}

function waitForRelease(rt, tag) {
  const deadline = rt.now() + PUBLISH_TIMEOUT_MS
  for (;;) {
    const url = publishedRelease(rt, tag)
    if (url) return url
    if (rt.now() > deadline) throw new Error(`${tag} was not published within ${PUBLISH_TIMEOUT_MS / 60_000} minutes; look at the Release workflow's runs, then run the same command again`)
    rt.sleep(POLL_MS)
  }
}

export function release(spec, { dryRun = false, local = false, date = today() } = {}, rt = systemRuntime()) {
  const state = readState(rt.dir)
  const current = JSON.parse(state.plugin).version
  const cut = state.released.includes(current)

  if (dryRun || local) {
    if (spec === current && cut) {
      rt.log(`${current} is already cut on main; without ${dryRun ? '--dry-run' : '--local'} this would finish publishing it`)
      return 0
    }
    const next = bump(current, spec, { allowCurrent: !cut })
    rt.log(`${current} -> ${next}${dryRun ? ' [dry run]' : ''}`)
    for (const [file, text] of releaseChanges(state, current, next, date)) {
      rt.log(`  ${dryRun ? 'would write' : 'wrote'} ${file}`)
      if (!dryRun) writeFileSync(join(rt.dir, file), text)
    }
    return 0
  }

  preflight(rt)
  // A version that is cut on main but not out is finished first, whatever was asked for: an
  // earlier run stopped after its pull request merged, and bumping again would strand it.
  if (cut) {
    const tag = `v${current}`
    const out = publishedRelease(rt, tag)
    if (!out) {
      rt.log(`${current} is on main but not published; finishing it`)
      // The Release workflow runs on the merge; starting it again is harmless when it already ran.
      must(rt, 'gh', ['workflow', 'run', 'release.yml', '--ref', 'main'])
      rt.log(`published ${waitForRelease(rt, tag)}`)
      return 0
    }
    if (spec === current) {
      rt.log(`${tag} is already published: ${out}`)
      return 0
    }
  }

  const next = bump(current, spec, { allowCurrent: !cut })
  const tag = `v${next}`
  const branch = `release/${tag}`
  rt.log(`${current} -> ${next}`)
  const url = openPullRequest(rt, branch) ?? prepare(rt, { current, next, date, branch, tag })
  try {
    waitForMerge(rt, url)
  } finally {
    rt.run('git', ['switch', 'main'])
  }
  syncMain(rt, branch)
  rt.log(`published ${waitForRelease(rt, tag)}`)
  return 0
}

// What the Release workflow runs on main.
export function publish(rt = systemRuntime(), sha = process.env.GITHUB_SHA) {
  const state = readState(rt.dir)
  const version = JSON.parse(state.plugin).version
  const tag = `v${version}`
  if (!state.released.includes(version)) {
    rt.log(`${version} has no ${releaseFile(version)} yet: nothing to publish`)
    return 0
  }
  if (rt.run('gh', ['release', 'view', tag, '--json', 'url']).code === 0) {
    rt.log(`${tag} is already published`)
    return 0
  }
  must(rt, process.execPath, ['scripts/check-release.mjs'])
  const dir = mkdtempSync(join(tmpdir(), 'release-notes-'))
  try {
    const notes = join(dir, 'notes.md')
    writeFileSync(notes, `${body(readFileSync(join(rt.dir, releaseFile(version)), 'utf8'))}\n`)
    rt.log(must(rt, 'gh', ['release', 'create', tag, '--target', sha || must(rt, 'git', ['rev-parse', 'HEAD']), '--title', tag, '--notes-file', notes]))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return 0
}

export function main(argv, rt = systemRuntime()) {
  const flags = new Set()
  let spec
  let date = today()
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--date') date = argv[++i] ?? ''
    else if (a.startsWith('--date=')) date = a.slice('--date='.length)
    else if (a.startsWith('--')) flags.add(a)
    else spec = a
  }
  if (!spec) {
    console.error('usage: node scripts/release.mjs <major|minor|patch|x.y.z> [--dry-run] [--local] [--date YYYY-MM-DD]\n       node scripts/release.mjs publish')
    return 2
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(`--date must be YYYY-MM-DD, got '${date}'`)
    return 2
  }
  if (spec === 'publish') return publish(rt)
  return release(spec, { dryRun: flags.has('--dry-run'), local: flags.has('--local'), date }, rt)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(`release: ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  }
}
