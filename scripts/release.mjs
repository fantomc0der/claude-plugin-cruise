#!/usr/bin/env node
// Cuts and publishes a release.
//
//   node scripts/release.mjs <major|minor|patch|x.y.z> [--dry-run] [--local] [--yes] [--date YYYY-MM-DD]
//   node scripts/release.mjs publish
//
// The first form, run on main, bumps the version in every manifest, moves
// changelog/unreleased.md into changelog/<version>.md, opens the release pull request, turns
// on auto-merge, waits for it to land, and waits for the Release workflow to publish.
// --dry-run only prints, and --local only writes the files. An option it does not know is
// refused, and so is a --dry-run that npm kept for itself because the "--" before the
// arguments was missing.
//
// After an interruption, run it again with the version it was releasing: an open release pull
// request is waited on, and a version that merged without being published is published,
// before anything new is cut and whatever argument is given. A main that is behind origin/main
// is fast-forwarded first. What an interruption leaves that may hold work (a release branch
// with no pull request, a draft release, a pull request in conflict) stops the run with the
// commands that clear it.
//
// Any run that would merge or publish something, a resumed one included, says what it is
// about to do and asks once first. --yes answers, and a run with no terminal needs it.
//
// `publish` is what the Release workflow runs on main: it creates the tag and the GitHub
// release for the manifests' version when that version has a changelog file and no release
// yet. The tag goes on the commit that added the changelog file, so a retry after main has
// moved on still tags the release's own commit.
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
const SPEC_RE = /^(major|minor|patch|\d+\.\d+\.\d+)$/
const RELEASE_BRANCH_RE = /^release\/v(\d+\.\d+\.\d+)$/
const FLAGS = ['--dry-run', '--local', '--yes']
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

export const isEntry = line => /^\s*[-*]\s+\S/.test(line)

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

// Asks one yes/no question on the terminal and exits 0 for yes, 1 for anything else. It runs
// as a child process because readline is asynchronous and this script is not.
export const ASK = `const rl = require('node:readline').createInterface({ input: process.stdin, output: process.stdout })
let yes = false
rl.question(process.argv[1], answer => {
  yes = /^y(es)?$/i.test(answer.trim())
  rl.close()
})
rl.on('close', () => process.exit(yes ? 0 : 1))`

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
    error: message => console.error(message),
    // The answer of the person at the terminal, or null when there is no terminal to ask on.
    confirm: question => (process.stdin.isTTY && process.stdout.isTTY ? spawnSync(process.execPath, ['-e', ASK, question], { stdio: 'inherit' }).status === 0 : null),
  }
}

function must(rt, command, args) {
  const r = rt.run(command, args)
  if (r.code !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${r.stderr || r.stdout}`)
  return r.stdout
}

const json = (rt, command, args) => JSON.parse(must(rt, command, args))

// What to run to pick a release up again. It names the version, because a keyword would be
// counted from wherever main has got to by then and could cut a second release.
const rerun = version => `npm run release -- ${version}`

// Refuses anything but a clean main that origin/main contains. A main that is only behind is
// fast-forwarded: that is where a run resumed after its pull request merged starts from.
function preflight(rt) {
  const branch = must(rt, 'git', ['branch', '--show-current'])
  const left = RELEASE_BRANCH_RE.exec(branch)
  if (left) {
    throw new Error(
      [
        `this checkout is on ${branch}, where a release run stopped before it got back to main. Nothing is discarded for you.`,
        `If its pull request is open, run \`git switch main\`, then \`${rerun(left[1])}\`.`,
        'If it has none, drop the attempt and start over:',
        '  git switch --discard-changes main',
        `  git clean -f ${releaseFile(left[1])}`,
        `  git branch -D ${branch}`,
        `  git push origin --delete ${branch}    (only if it was pushed)`,
        `  ${rerun(left[1])}`,
      ].join('\n'),
    )
  }
  if (branch !== 'main') throw new Error('switch to main first')
  if (must(rt, 'git', ['status', '--porcelain'])) throw new Error('the working tree is not clean')
  must(rt, 'gh', ['auth', 'status'])
  must(rt, 'git', ['fetch', 'origin', 'main', '--tags'])
  const [behind, ahead] = must(rt, 'git', ['rev-list', '--left-right', '--count', 'origin/main...HEAD']).split(/\s+/).map(Number)
  if (ahead > 0) throw new Error(behind > 0 ? 'main and origin/main have diverged; a release is cut from origin/main' : `main has ${ahead} commit(s) that origin/main does not; a release is cut from origin/main`)
  if (behind > 0) {
    must(rt, 'git', ['merge', '--ff-only', 'origin/main'])
    rt.log(`fast-forwarded main over ${behind} commit(s) from origin/main`)
  }
}

// The URL of the published release for a tag, or null when there is none. A draft stops the
// run: nothing here publishes someone's draft, and creating the release beside it would fail.
function publishedRelease(rt, tag) {
  const r = rt.run('gh', ['release', 'view', tag, '--json', 'url,isDraft'])
  if (r.code !== 0) return null
  const release = JSON.parse(r.stdout)
  if (release.isDraft) throw new Error(`${tag} exists as a draft release (${release.url}), which is not published or replaced for you. Publish it, or delete it with \`gh release delete ${tag}\`, then run \`${rerun(tag.slice(1))}\``)
  return release.url
}

// The open release pull requests into main, from branches of this repository only. A fork can
// name a branch release/v9.9.9, and what is found here gets merged.
function openReleases(rt) {
  return json(rt, 'gh', ['pr', 'list', '--base', 'main', '--state', 'open', '--limit', '1000', '--json', 'url,headRefName,isCrossRepository'])
    .filter(pr => pr.isCrossRepository === false && RELEASE_BRANCH_RE.test(pr.headRefName))
    .map(pr => {
      const version = RELEASE_BRANCH_RE.exec(pr.headRefName)[1]
      return { url: pr.url, branch: pr.headRefName, version, tag: `v${version}` }
    })
}

// A release branch without an open pull request is what an interrupted run or a closed pull
// request leaves behind. It may hold work, so it is reported and never deleted here.
function refuseLeftovers(rt, { version, tag, branch }) {
  if (must(rt, 'git', ['tag', '--list', tag])) throw new Error(`tag ${tag} already exists`)
  const commands = []
  if (must(rt, 'git', ['branch', '--list', branch])) commands.push(`git branch -D ${branch}`)
  if (must(rt, 'git', ['ls-remote', '--heads', 'origin', `refs/heads/${branch}`])) commands.push(`git push origin --delete ${branch}`)
  if (commands.length === 0) return
  throw new Error([`${branch} is left over without an open pull request: a release run was interrupted, or its pull request was closed. Delete it, then run \`${rerun(version)}\`:`, ...commands.map(c => `  ${c}`)].join('\n'))
}

// The one question a run asks before it merges or publishes anything, whether it cuts a release
// or finishes one. npm keeps the flags it knows for itself (`npm run release patch --local`
// arrives here as `patch`), so this is what stops a mistyped preview. `what` says what is about
// to happen, and `version` is the release it happens to.
function confirm(rt, yes, what, version) {
  if (yes) return
  const answer = rt.confirm(`${what}? [y/N] `)
  if (answer === null) throw new Error(`this needs a yes, and there is no terminal to ask on: ${what}. To go ahead, pass --yes after the "--": ${rerun(version)} --yes`)
  if (!answer) throw new Error('stopped at your answer; nothing was cut, merged, or published')
}

// Branch, write, check, commit, push, open the pull request, and go back to main, so the wait
// that follows can be interrupted without leaving the checkout on the release branch. A step
// that fails before the pull request exists is undone, so the next run starts from a clean main.
function prepare(rt, { next, branch, tag, changes }) {
  must(rt, 'git', ['switch', '-c', branch])
  let committed = false
  let pushed = false
  let url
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
    url = must(rt, 'gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', `chore: release ${tag}`, '--body', `Releases ${tag}. Merging this publishes it: the Release workflow tags the merge commit and creates the GitHub release from \`${releaseFile(next)}\`.\n\n${notes}`])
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
  rt.log(`opened ${url}`)
  must(rt, 'git', ['switch', 'main'])
  return url
}

function merge(rt, url, extra = []) {
  const head = json(rt, 'gh', ['pr', 'view', url, '--json', 'headRefOid']).headRefOid
  return rt.run('gh', ['pr', 'merge', url, '--squash', '--delete-branch', '--match-head-commit', head, ...extra])
}

// Turns on auto-merge and polls until the pull request lands. Where auto-merge is not
// available, merges as soon as GitHub reports nothing in the way.
function waitForMerge(rt, { url, branch, version }) {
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
      if (pr.mergeStateStatus === 'DIRTY') {
        throw new Error(
          [
            `${url} conflicts with main, most likely because a changelog entry landed after the release was cut. It cannot merge as it is. Cut the release again from the current main:`,
            `  gh pr close ${url}`,
            `  git push origin --delete ${branch}`,
            `  git branch -D ${branch}`,
            `  ${rerun(version)}`,
          ].join('\n'),
        )
      }
      const failed = (pr.statusCheckRollup ?? []).find(c => c.status === 'COMPLETED' && FAILED.includes(c.conclusion))
      if (failed) throw new Error(`check "${failed.name}" ended ${failed.conclusion} on ${url}; once it passes, \`${rerun(version)}\` picks the release up again`)
      if (pr.mergeStateStatus !== last) rt.log(`pull request is ${pr.mergeStateStatus}`)
      last = pr.mergeStateStatus
      if (pr.mergeStateStatus === 'BEHIND') rt.run('gh', ['pr', 'update-branch', url])
      if (pr.mergeStateStatus === 'CLEAN' && auto.code !== 0) merge(rt, url)
    }
    if (rt.now() > deadline) throw new Error(`${url} did not merge within ${MERGE_TIMEOUT_MS / 60_000} minutes; run \`${rerun(version)}\` to keep waiting`)
    rt.sleep(POLL_MS)
  }
}

function dropBranch(rt, branch) {
  if (must(rt, 'git', ['branch', '--list', branch])) must(rt, 'git', ['branch', '-D', branch])
}

function syncMain(rt, branch) {
  must(rt, 'git', ['switch', 'main'])
  must(rt, 'git', ['pull', '--ff-only', 'origin', 'main'])
  dropBranch(rt, branch)
}

function waitForRelease(rt, tag) {
  const deadline = rt.now() + PUBLISH_TIMEOUT_MS
  for (;;) {
    const url = publishedRelease(rt, tag)
    if (url) return url
    if (rt.now() > deadline) throw new Error(`${tag} was not published within ${PUBLISH_TIMEOUT_MS / 60_000} minutes; look at the Release workflow's runs (\`gh run list --workflow release.yml\`), then run \`${rerun(tag.slice(1))}\``)
    rt.sleep(POLL_MS)
  }
}

// Sees an open release pull request through its merge and the publish that follows.
function finish(rt, { url, branch, version, tag }) {
  waitForMerge(rt, { url, branch, version })
  syncMain(rt, branch)
  rt.log(`published ${waitForRelease(rt, tag)}`)
  return 0
}

function versions(rt) {
  const state = readState(rt.dir)
  const current = JSON.parse(state.plugin).version
  return { state, current, cut: state.released.includes(current) }
}

export function release(spec, { dryRun = false, local = false, yes = false, date = today() } = {}, rt = systemRuntime()) {
  if (dryRun || local) {
    const { state, current, cut } = versions(rt)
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
  // Read only now: preflight may have fast-forwarded main onto the release this run resumes.
  const { state, current, cut } = versions(rt)
  // A version that is cut on main but not out is finished first, whatever was asked for: an
  // earlier run stopped after its pull request merged, and bumping again would strand it.
  if (cut) {
    const tag = `v${current}`
    dropBranch(rt, `release/${tag}`)
    const out = publishedRelease(rt, tag)
    if (!out) {
      confirm(rt, yes, spec === current ? `publish ${tag}, which is on main but not published` : `'${spec}' is not cut while ${current} is on main but not published. Publish ${tag} instead`, current)
      rt.log(`${current} is on main but not published; finishing it${spec === current ? '' : `, and nothing new is cut for '${spec}'`}`)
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

  // An open release is finished too, whatever was asked for: a second release pull request
  // would compete with it for the same changelog entries.
  const open = openReleases(rt)
  if (open.length > 1) throw new Error([`${open.length} release pull requests are open. Close all but the one to release, then run this again with its version:`, ...open.map(pr => `  ${pr.url} (${pr.branch})`)].join('\n'))
  if (open.length === 1) {
    const [pr] = open
    let asked = null
    try {
      asked = bump(current, spec, { allowCurrent: !cut })
    } catch {
      // An argument that cannot be cut from here does not name the open release either.
    }
    const other = asked !== pr.version
    publishedRelease(rt, pr.tag)
    confirm(rt, yes, other ? `'${spec}' is not cut while a release pull request for ${pr.tag} is open (${pr.url}). Finish the release of ${pr.tag} instead: merge that pull request and publish it` : `finish the release of ${pr.tag}: merge its open pull request (${pr.url}) and publish it`, pr.version)
    rt.log(other ? `a release pull request for ${pr.tag} is already open (${pr.url}); finishing that release, and nothing is cut for '${spec}'` : `the release pull request for ${pr.tag} is open: ${pr.url}`)
    finish(rt, pr)
    if (other) rt.log(`nothing was cut for '${spec}'; ask again now that ${pr.tag} is out`)
    return 0
  }

  const next = bump(current, spec, { allowCurrent: !cut })
  const tag = `v${next}`
  const branch = `release/${tag}`
  const changes = releaseChanges(state, current, next, date)
  const out = publishedRelease(rt, tag)
  if (out) throw new Error(`${tag} is already published (${out}) although main is at ${current}; pick a version above it`)
  refuseLeftovers(rt, { version: next, tag, branch })
  confirm(rt, yes, `release ${current} -> ${next}: open the pull request, merge it, and publish ${tag}`, next)
  rt.log(`${current} -> ${next}`)
  const url = prepare(rt, { next, branch, tag, changes })
  return finish(rt, { url, branch, version: next, tag })
}

// The commit on the checked-out branch that added the version's changelog file, the latest one
// if it was added more than once: the release pull request's merge, however far the branch has
// moved since. A shallow clone reports every file as added by its oldest commit, so it cannot
// answer.
export function releaseCommit(rt, version) {
  const file = releaseFile(version)
  if (must(rt, 'git', ['rev-parse', '--is-shallow-repository']) === 'true') throw new Error(`this clone is shallow, so the commit that added ${file} cannot be found; fetch the full history (fetch-depth: 0 on actions/checkout, or \`git fetch --unshallow\`)`)
  const sha = must(rt, 'git', ['log', '--first-parent', '--diff-filter=A', '--format=%H', 'HEAD', '--', file]).split('\n')[0]
  if (!sha) throw new Error(`no commit on this branch adds ${file}`)
  return sha
}

// The commit a tag on origin points at, through an annotated tag, or null when origin has no such tag.
export function tagCommit(rt, tag) {
  const lines = must(rt, 'git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]).split('\n').filter(Boolean)
  const line = lines.find(l => l.endsWith('^{}')) ?? lines[0]
  return line ? line.split(/\s+/)[0] : null
}

const TOKEN_LIMIT = [
  'GitHub can refuse this to the workflow token once main has moved past the release commit: a release on a commit that no branch or tag points at needs the workflow permission where workflow files are involved, and GITHUB_TOKEN cannot be given it.',
  'In that case, publish from an up-to-date checkout of main with your own login: node scripts/release.mjs publish',
].join('\n')

// What the Release workflow runs on main. It tags the commit that released the version, not
// the commit it runs on: a retry runs on whatever main has become since.
export function publish(rt = systemRuntime()) {
  const state = readState(rt.dir)
  const version = JSON.parse(state.plugin).version
  const tag = `v${version}`
  if (!state.released.includes(version)) {
    rt.log(`${version} has no ${releaseFile(version)} yet: nothing to publish`)
    return 0
  }
  if (publishedRelease(rt, tag)) {
    rt.log(`${tag} is already published`)
    return 0
  }
  must(rt, process.execPath, ['scripts/check-release.mjs'])
  const target = releaseCommit(rt, version)
  // gh ignores --target for a tag that exists, so a tag anywhere else would be released as it is.
  const tagged = tagCommit(rt, tag)
  if (tagged && tagged !== target) throw new Error(`tag ${tag} already exists on ${tagged}, but ${releaseFile(version)} was added in ${target}; nothing was published. If the tag is wrong, delete it with \`git push origin --delete ${tag}\`, then run \`${rerun(version)}\``)
  const dir = mkdtempSync(join(tmpdir(), 'release-notes-'))
  try {
    const notes = join(dir, 'notes.md')
    writeFileSync(notes, `${body(readFileSync(join(rt.dir, releaseFile(version)), 'utf8'))}\n`)
    const created = rt.run('gh', ['release', 'create', tag, '--target', target, '--title', tag, '--notes-file', notes])
    if (created.code !== 0) {
      const why = created.stderr || created.stdout
      throw new Error(`gh release create ${tag} --target ${target} failed: ${why}${/\b403\b|not accessible by integration/i.test(why) ? `\n${TOKEN_LIMIT}` : ''}`)
    }
    rt.log(created.stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return 0
}

const USAGE = `usage: node scripts/release.mjs <major|minor|patch|x.y.z> [--dry-run] [--local] [--yes] [--date YYYY-MM-DD]
       node scripts/release.mjs publish
through npm, everything goes after "--": npm run release -- patch --dry-run`

function usage(rt, problem) {
  rt.error(problem ? `${problem}\n${USAGE}` : USAGE)
  return 2
}

// `env` is where npm leaves the flags it kept for itself: `npm run release patch --dry-run`
// arrives as `patch` with npm_config_dry_run set.
export function main(argv, rt = systemRuntime(), env = process.env) {
  const flags = new Set()
  const positional = []
  let date
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--date') date = argv[++i] ?? ''
    else if (a.startsWith('--date=')) date = a.slice('--date='.length)
    else if (FLAGS.includes(a)) flags.add(a)
    else if (a.startsWith('-')) return usage(rt, `unknown option '${a}'`)
    else positional.push(a)
  }
  if (positional.length === 0) return usage(rt)
  if (positional.length > 1) return usage(rt, `expected one argument, got ${positional.length}: ${positional.join(' ')}`)
  const [spec] = positional
  const dryRun = flags.has('--dry-run')
  const swallowed = !dryRun && Boolean(env.npm_config_dry_run) && env.npm_config_dry_run !== 'false'
  if (spec === 'publish') {
    if (flags.size > 0 || date !== undefined || swallowed) return usage(rt, 'publish takes no options')
    return publish(rt)
  }
  if (!SPEC_RE.test(spec)) return usage(rt, `'${spec}' is not major, minor, patch, x.y.z, or publish`)
  if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    rt.error(`--date must be YYYY-MM-DD, got '${date}'`)
    return 2
  }
  if (swallowed) {
    rt.error(`npm kept --dry-run for itself, so this would have been a real release, and nothing was run. Everything goes after "--": npm run release -- ${spec} --dry-run`)
    return 2
  }
  return release(spec, { dryRun, local: flags.has('--local'), yes: flags.has('--yes'), date: date ?? today() }, rt)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(`release: ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  }
}
