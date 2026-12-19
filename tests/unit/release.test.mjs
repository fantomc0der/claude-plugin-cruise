import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ASK, addToIndex, body, bump, cutUnreleased, main, publish, readState, release, releaseChanges, releaseCommit, releasedVersions, setVersion, tagCommit } from '../../scripts/release.mjs'
import { checkChangelog, checkDiff, checkManifests, isShipped } from '../../scripts/check-release.mjs'

const UNRELEASED = '# Unreleased\n\n### Fixed\n\n- A bug.\n'
const INDEX = '# Changelog\n\nIntro.\n\n- [0.1.0](changelog/0.1.0.md), 2026-10-01\n'

test('bump handles the three keywords and an explicit version above the current one', () => {
  assert.equal(bump('0.1.0', 'patch'), '0.1.1')
  assert.equal(bump('0.1.9', 'minor'), '0.2.0')
  assert.equal(bump('1.4.2', 'major'), '2.0.0')
  assert.equal(bump('0.1.0', '0.3.0'), '0.3.0')
  assert.throws(() => bump('0.2.0', '0.1.5'), /below the current/)
  assert.throws(() => bump('0.1.0', 'huge'), /not major, minor, patch/)
})

test('bump releases the current version as is only when it was never released', () => {
  assert.throws(() => bump('0.1.0', '0.1.0'), /already released/)
  assert.equal(bump('0.1.0', '0.1.0', { allowCurrent: true }), '0.1.0')
})

test('setVersion rewrites only the version fields and keeps the rest of the file byte for byte', () => {
  const text = '{\n  "name": "x",\n  "version": "0.1.0",\n  "engines": { "node": ">=18" }\n}\n'
  assert.equal(setVersion(text, '0.1.0', '0.2.0'), text.replace('"version": "0.1.0"', '"version": "0.2.0"'))
  const lock = '{"version": "0.1.0", "packages": {"": {"version": "0.1.0"}, "node_modules/a": {"version": "0.1.0"}}}'
  const out = setVersion(lock, '0.1.0', '0.2.0', 2)
  assert.equal(JSON.parse(out).packages['node_modules/a'].version, '0.1.0')
  assert.throws(() => setVersion(text, '0.1.0', '0.2.0', 2), /expected 2/)
})

test('releasedVersions reads the versions from the file names, newest first', () => {
  assert.deepEqual(releasedVersions(['0.9.0.md', 'unreleased.md', '0.10.0.md', '0.1.0.md', 'notes.txt']), ['0.10.0', '0.9.0', '0.1.0'])
})

test('cutUnreleased puts the entries under a dated title and refuses to release nothing', () => {
  assert.equal(cutUnreleased(UNRELEASED, '0.1.1', '2026-10-11'), '# 0.1.1 - 2026-10-11\n\n### Fixed\n\n- A bug.\n')
  assert.throws(() => cutUnreleased('# Unreleased\n', '0.1.1', '2026-10-11'), /no entries/)
})

test('body is a changelog file without its title, as the release notes use it', () => {
  assert.equal(body('# 0.1.1 - 2026-10-11\r\n\r\n### Fixed\r\n\r\n- A bug.\r\n\r\n'), '### Fixed\n\n- A bug.')
})

test('addToIndex lists the first release after the introduction and later ones above it', () => {
  const first = addToIndex('# Changelog\n\nIntro.\n', '0.1.0', '2026-10-01')
  assert.equal(first, INDEX)
  assert.equal(addToIndex(first, '0.1.1', '2026-10-11'), '# Changelog\n\nIntro.\n\n- [0.1.1](changelog/0.1.1.md), 2026-10-11\n- [0.1.0](changelog/0.1.0.md), 2026-10-01\n')
})

test('checkManifests wants one version across plugin, package, and lock', () => {
  const lock = v => ({ version: v, packages: { '': { version: v } } })
  assert.deepEqual(checkManifests({ plugin: { version: '0.1.0' }, pkg: { version: '0.1.0' }, lock: lock('0.1.0') }), [])
  assert.equal(checkManifests({ plugin: { version: '0.1.0' }, pkg: { version: '0.2.0' }, lock: lock('0.1.0') }).length, 1)
  assert.equal(checkManifests({ plugin: { version: '0.2.0' }, pkg: { version: '0.2.0' }, lock: lock('0.1.0') }).length, 2)
  assert.deepEqual(checkManifests({ plugin: { version: '0.1.0' }, pkg: { version: '0.1.0' }, lock: undefined }), [])
})

test('checkChangelog accepts no release files before the first release and the newest one matching the version', () => {
  assert.deepEqual(checkChangelog({ unreleased: UNRELEASED, released: [], index: '# Changelog\n' }, '0.1.0'), [])
  assert.deepEqual(checkChangelog({ unreleased: UNRELEASED, released: ['0.1.0'], index: INDEX }, '0.1.0'), [])
  assert.match(checkChangelog({ unreleased: UNRELEASED, released: ['0.1.0'], index: INDEX }, '0.2.0')[0], /newest file under changelog\/ is for 0\.1\.0/)
  assert.match(checkChangelog({ unreleased: UNRELEASED, released: ['0.1.1', '0.1.0'], index: addToIndex(INDEX, '0.1.1', '2026-10-11') }, '0.1.0')[0], /bump them/)
  assert.match(checkChangelog({ unreleased: null, released: ['0.1.0'], index: INDEX }, '0.1.0')[0], /unreleased\.md is missing/)
  assert.match(checkChangelog({ unreleased: UNRELEASED, released: ['0.1.0'], index: '# Changelog\n' }, '0.1.0')[0], /does not list changelog\/0\.1\.0\.md/)
})

test('isShipped names what a user of the plugin receives', () => {
  for (const p of ['src/cli.mjs', 'bin/cruise', 'hooks/register.ts', 'hooks/lib/view.ts', 'skills/cruise/SKILL.md', 'agents/builder.md', '.claude-plugin/plugin.json', 'types/index.d.ts']) assert.ok(isShipped(p), p)
  for (const p of ['hooks/register.test.ts', 'tests/unit/cli.test.mjs', 'README.md', 'package.json', '.github/workflows/ci.yml', 'types/vendor/claude-code.d.ts']) assert.ok(!isShipped(p), p)
})

// A pull request's diff as [status, path] pairs, against a base that has UNRELEASED and 0.1.0.
const diff = (changes, extra = {}) =>
  checkDiff({ changes: changes.map(([status, path]) => ({ status, path })), baseVersion: '0.1.0', version: '0.1.0', baseUnreleased: UNRELEASED, unreleased: UNRELEASED, notes: null, released: ['0.1.0'], ...extra })
const SHIPS = ['M', 'src/cli.mjs']

test('checkDiff wants an entry the base does not have with shipped changes', () => {
  const NONE = /1 shipped file\(s\) changed without a new or reworded entry in changelog\/unreleased\.md \(src\/cli\.mjs\).*skip-changelog/
  assert.deepEqual(diff([['M', 'README.md']]), [])
  assert.deepEqual(diff([SHIPS, ['M', 'changelog/unreleased.md']], { unreleased: `${UNRELEASED}- Another bug.\n` }), [])
  assert.deepEqual(diff([SHIPS, ['M', 'changelog/unreleased.md']], { unreleased: UNRELEASED.replace('A bug.', 'A bug, and its cause.') }), [])
  assert.deepEqual(diff([SHIPS, ['A', 'changelog/unreleased.md']], { baseUnreleased: null }), [])
  assert.match(diff([SHIPS])[0], NONE)
  assert.match(diff([SHIPS, ['M', 'CHANGELOG.md']])[0], NONE)
  for (const unreleased of ['# Unreleased\n', '# Unreleased\n\n\n### Fixed\n\n*   A  bug. \r\n', `${UNRELEASED}\nA line that is not an entry.\n`, UNRELEASED.replace('Fixed', 'Changed')]) {
    const errors = diff([SHIPS, ['M', 'changelog/unreleased.md']], { unreleased })
    assert.equal(errors.length, 1, unreleased)
    assert.match(errors[0], NONE)
  }
})

test('checkDiff protects the changelog file of a released version, and only that', () => {
  for (const status of ['M', 'D', 'T']) {
    const errors = diff([[status, 'changelog/0.1.0.md']])
    assert.equal(errors.length, 1, status)
    assert.match(errors[0], /^changelog\/0\.1\.0\.md is the changelog of a released version and was (modified|deleted or renamed);.*skip-changelog/)
  }
  assert.deepEqual(diff([['M', 'changelog/unreleased.md'], ['M', 'CHANGELOG.md'], ['M', 'docs/changelog/0.1.0.md']]), [])
  // An edit to released notes is no entry either, so a shipped change beside it is two errors.
  assert.equal(diff([SHIPS, ['M', 'changelog/0.1.0.md']]).length, 2)
  assert.deepEqual(diff([SHIPS, ['M', 'changelog/0.1.0.md']], { skip: true }), [])
})

const RELEASE = [['M', '.claude-plugin/plugin.json'], ['M', 'package.json'], ['M', 'package-lock.json'], ['A', 'changelog/0.1.1.md'], ['M', 'changelog/unreleased.md'], ['M', 'CHANGELOG.md']]
const RELEASED = { version: '0.1.1', unreleased: '# Unreleased\n', notes: '# 0.1.1 - 2026-10-11\n\n### Fixed\n\n- A bug.\n', released: ['0.1.1', '0.1.0'] }

test('checkDiff wants a file for the version and no entries left over when the version moves up', () => {
  assert.deepEqual(diff(RELEASE, RELEASED), [])
  const errors = diff(RELEASE.filter(([, path]) => path !== 'changelog/0.1.1.md'), { version: '0.1.1', skip: true })
  assert.equal(errors.length, 2)
  assert.match(errors[0], /there is no changelog\/0\.1\.1\.md/)
  assert.match(errors[1], /still has entries/)
})

test('checkDiff lets the release file answer for the version bump, not for other shipped changes', () => {
  assert.match(diff([...RELEASE, SHIPS], RELEASED)[0], /1 shipped file\(s\) changed without a new or reworded entry.*src\/cli\.mjs/)
  assert.deepEqual(diff([...RELEASE, SHIPS], { ...RELEASED, notes: `${RELEASED.notes}- Another bug.\n` }), [])
})

test('checkDiff lets skip-changelog through the revert of a release, which puts the entries back', () => {
  const revert = RELEASE.map(([status, path]) => [status === 'A' ? 'D' : status, path])
  const before = { baseVersion: '0.1.1', baseUnreleased: '# Unreleased\n' }
  assert.deepEqual(diff(revert, { ...before, skip: true }), [])
  const errors = diff(revert, before)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /changelog\/0\.1\.1\.md .*deleted or renamed/)
})

// A checkout with one released version, and a runtime that answers git, gh, npm and node from
// a table: the first key a command line starts with wins, and a list is consumed one reply a call.
// `answer` is what the person at the terminal says to the release question; null is no terminal.
function project({ version = '0.1.0', released = ['0.1.0'], unreleased = UNRELEASED } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cruise-release-'))
  mkdirSync(join(dir, '.claude-plugin'))
  mkdirSync(join(dir, 'changelog'))
  writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), `{\n  "name": "x",\n  "version": "${version}"\n}\n`)
  writeFileSync(join(dir, 'package.json'), `{\n  "name": "x",\n  "version": "${version}"\n}\n`)
  writeFileSync(join(dir, 'package-lock.json'), `{\n  "version": "${version}",\n  "packages": {\n    "": {\n      "version": "${version}"\n    }\n  }\n}\n`)
  writeFileSync(join(dir, 'changelog', 'unreleased.md'), unreleased)
  let index = '# Changelog\n\nIntro.\n'
  for (const v of released) {
    writeFileSync(join(dir, 'changelog', `${v}.md`), `# ${v} - 2026-10-01\n\n### Added\n\n- Everything in ${v}.\n`)
    index = addToIndex(index, v, '2026-10-01')
  }
  writeFileSync(join(dir, 'CHANGELOG.md'), index)
  return dir
}

function runtime(dir, replies, { answer = true } = {}) {
  const calls = []
  const logs = []
  const errors = []
  const asked = []
  let clock = 0
  const rt = {
    dir,
    calls,
    logs,
    errors,
    asked,
    run(command, args) {
      const line = `${command === process.execPath ? 'node' : command} ${args.join(' ')}`
      calls.push(line)
      const key = Object.keys(replies).find(k => line.startsWith(k))
      let reply = key === undefined ? '' : replies[key]
      if (Array.isArray(reply)) reply = reply.length > 1 ? reply.shift() : reply[0]
      if (typeof reply === 'function') reply = reply(args)
      return typeof reply === 'string' ? { code: 0, stdout: reply, stderr: '' } : { stdout: '', stderr: '', ...reply }
    },
    sleep: ms => (clock += ms),
    now: () => clock,
    log: message => logs.push(message),
    error: message => errors.push(message),
    confirm: question => (asked.push(question), answer),
  }
  return rt
}

const CLEAN_MAIN = { 'git status': '', 'git branch --show-current': 'main', 'git rev-list': '0\t0' }
const NOT_FOUND = { code: 1, stderr: 'release not found' }
const OUT = JSON.stringify({ url: 'https://example.test/releases/v0.1.1', isDraft: false })
const DRAFT = JSON.stringify({ url: 'https://example.test/releases/untagged-1', isDraft: true })
const PR = 'https://example.test/pull/9'
const HEAD = { [`gh pr view ${PR} --json headRefOid`]: JSON.stringify({ headRefOid: 'abc123' }) }
const pullRequest = (version, extra = {}) => ({ url: PR, headRefName: `release/v${version}`, isCrossRepository: false, ...extra })
const OPEN = JSON.stringify([pullRequest('0.1.1')])
// What `gh pr view --json state,...` answers, one state a poll and the last one from then on.
const viewing = (...states) => ({ [`gh pr view ${PR} --json state`]: states.map(s => JSON.stringify(s)) })
const version = dir => JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')).version
// Anything a release does that someone else can see.
const VISIBLE = /^git (switch -c|commit|push)|^gh (pr (create|merge|update-branch)|workflow|release create)/
const visible = rt => rt.calls.filter(c => VISIBLE.test(c))

test('release opens the pull request, returns to main, turns on auto-merge, waits for it, and reports the published release', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, {
    ...CLEAN_MAIN,
    'gh release view v0.1.0': OUT,
    'gh release view v0.1.1': [NOT_FOUND, OUT],
    'gh pr list': '[]',
    'gh pr create': PR,
    ...HEAD,
    ...viewing({ state: 'OPEN', mergeStateStatus: 'BLOCKED', statusCheckRollup: [{ name: 'check', status: 'IN_PROGRESS' }] }, { state: 'MERGED' }),
  })
  assert.equal(release('patch', { date: '2026-10-11' }, rt), 0)
  assert.equal(version(dir), '0.1.1')
  assert.equal(JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')).packages[''].version, '0.1.1')
  assert.equal(readFileSync(join(dir, 'changelog', '0.1.1.md'), 'utf8'), '# 0.1.1 - 2026-10-11\n\n### Fixed\n\n- A bug.\n')
  assert.equal(readFileSync(join(dir, 'changelog', 'unreleased.md'), 'utf8'), '# Unreleased\n')
  assert.match(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), /- \[0\.1\.1\]\(changelog\/0\.1\.1\.md\), 2026-10-11\n- \[0\.1\.0\]/)
  const order = ['git switch -c release/v0.1.1', 'node scripts/check-release.mjs', 'npm test', 'git commit -m chore: release v0.1.1', 'git push -u origin release/v0.1.1', 'gh pr create', 'git switch main', `gh pr merge ${PR} --squash --delete-branch --match-head-commit abc123 --auto`, 'git pull --ff-only origin main']
  const at = order.map(o => rt.calls.findIndex(c => c.startsWith(o)))
  assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1])), `${at}`)
  assert.match(rt.calls.find(c => c.startsWith('gh pr create')), /### Fixed\n\n- A bug\./)
  assert.match(rt.asked[0], /0\.1\.0 -> 0\.1\.1/)
  assert.ok(rt.calls.indexOf('git switch -c release/v0.1.1') > rt.calls.findIndex(c => c.startsWith('gh pr list')))
  assert.equal(rt.logs.at(-1), 'published https://example.test/releases/v0.1.1')
})

test('release undoes its branch and files when a check fails before the pull request exists', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': NOT_FOUND, 'gh pr list': '[]', 'npm test': { code: 1, stderr: '1 failing' } })
  assert.throws(() => release('patch', {}, rt), /npm test failed: 1 failing/)
  assert.ok(!existsSync(join(dir, 'changelog', '0.1.1.md')))
  assert.ok(rt.calls.some(c => c.startsWith('git restore --staged --worktree')))
  assert.ok(rt.calls.includes('git branch -D release/v0.1.1'))
  assert.ok(!rt.calls.some(c => c.startsWith('gh pr create') || c.startsWith('git push')))
})

test('release stops when a check fails on the pull request, and refuses a dirty tree or another branch', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const failing = { state: 'OPEN', mergeStateStatus: 'BLOCKED', statusCheckRollup: [{ name: 'check (ubuntu-latest)', status: 'COMPLETED', conclusion: 'FAILURE' }] }
  const open = { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': NOT_FOUND, 'gh pr list': OPEN, ...HEAD, ...viewing(failing) }
  assert.throws(() => release('patch', {}, runtime(dir, open)), /check "check \(ubuntu-latest\)" ended FAILURE.*npm run release -- 0\.1\.1/)
  assert.throws(() => release('patch', {}, runtime(dir, { ...CLEAN_MAIN, 'git status': ' M README.md' })), /not clean/)
  assert.throws(() => release('patch', {}, runtime(dir, { ...CLEAN_MAIN, 'git branch --show-current': 'feature' })), /switch to main/)
})

test('release merges directly once nothing is in the way where auto-merge is not available', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, {
    ...CLEAN_MAIN,
    'gh release view v0.1.0': OUT,
    'gh release view v0.1.1': [NOT_FOUND, OUT],
    'gh pr list': OPEN,
    ...HEAD,
    'gh pr merge': args => (args.includes('--auto') ? { code: 1, stderr: 'auto merge is not allowed for this repository' } : ''),
    ...viewing({ state: 'OPEN', mergeStateStatus: 'CLEAN' }, { state: 'MERGED' }),
  })
  assert.equal(release('patch', {}, rt), 0)
  assert.ok(rt.calls.includes(`gh pr merge ${PR} --squash --delete-branch --match-head-commit abc123`))
  assert.ok(!rt.calls.some(c => c.startsWith('git switch -c')))
})

test('release brings a pull request that fell behind main up to date and keeps waiting', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, OUT], 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'OPEN', mergeStateStatus: 'BEHIND' }, { state: 'OPEN', mergeStateStatus: 'BLOCKED' }, { state: 'MERGED' }) })
  assert.equal(release('0.1.1', {}, rt), 0)
  assert.equal(rt.calls.filter(c => c === `gh pr update-branch ${PR}`).length, 1)
  assert.equal(rt.logs.at(-1), 'published https://example.test/releases/v0.1.1')
})

test('release says how to cut again when the pull request conflicts with main', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': NOT_FOUND, 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'OPEN', mergeStateStatus: 'DIRTY' }) })
  assert.throws(
    () => release('patch', {}, rt),
    e => {
      for (const line of [`gh pr close ${PR}`, 'git push origin --delete release/v0.1.1', 'git branch -D release/v0.1.1', 'npm run release -- 0.1.1']) assert.ok(e.message.includes(`\n  ${line}`), line)
      return /conflicts with main/.test(e.message)
    },
  )
  assert.ok(!rt.calls.some(c => c.startsWith('gh pr close') || c.startsWith('git push') || c.startsWith('git branch -D')))
})

test('release finishes a version that is cut on main but not published, whatever argument it is given', t => {
  const dir = project({ unreleased: '# Unreleased\n\n### Added\n\n- Work for the release after this one.\n' })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const spec of ['0.1.0', 'patch', 'minor']) {
    const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view': [NOT_FOUND, OUT] })
    assert.equal(release(spec, {}, rt), 0)
    assert.ok(rt.calls.includes('gh release view v0.1.0 --json url,isDraft'), spec)
    assert.ok(rt.calls.includes('gh workflow run release.yml --ref main'), spec)
    assert.ok(!rt.calls.some(c => c.startsWith('gh pr') || c.startsWith('git switch -c')), spec)
    assert.equal(version(dir), '0.1.0', spec)
    assert.equal(rt.asked.length, 1, spec)
  }
})

test('release does nothing for the current version once it is out, without asking, and cuts the next one when asked', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const out = runtime(dir, { ...CLEAN_MAIN, 'gh release view': OUT }, { answer: null })
  assert.equal(release('0.1.0', {}, out), 0)
  assert.ok(!out.calls.some(c => c.startsWith('gh workflow') || c.startsWith('gh pr')))
  assert.match(out.logs.at(-1), /already published/)
  assert.deepEqual(out.asked, [])
  const next = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, OUT], 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'MERGED' }) })
  assert.equal(release('patch', {}, next), 0)
  assert.ok(!next.calls.some(c => c.startsWith('gh workflow')))
  assert.equal(next.logs.at(-1), 'published https://example.test/releases/v0.1.1')
})

test('release --dry-run and --local touch neither git nor GitHub, and ask nothing', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dry = runtime(dir, {}, { answer: null })
  assert.equal(release('minor', { dryRun: true }, dry), 0)
  assert.ok(!existsSync(join(dir, 'changelog', '0.2.0.md')))
  const local = runtime(dir, {}, { answer: null })
  assert.equal(release('minor', { local: true, date: '2026-10-11' }, local), 0)
  assert.ok(existsSync(join(dir, 'changelog', '0.2.0.md')))
  assert.deepEqual([...dry.calls, ...local.calls, ...dry.asked, ...local.asked], [])
})

test('a real release asks first, and a no, or no terminal to ask on, stops it before anything is visible', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const replies = () => ({ ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, OUT], 'gh pr list': '[]', 'gh pr create': PR, ...HEAD, ...viewing({ state: 'MERGED' }) })
  const no = runtime(dir, replies(), { answer: false })
  assert.throws(() => main(['patch'], no, {}), /stopped at your answer; nothing was cut, merged, or published/)
  const nobody = runtime(dir, replies(), { answer: null })
  assert.throws(() => main(['patch'], nobody, {}), /no terminal to ask on.*npm run release -- 0\.1\.1 --yes/)
  for (const rt of [no, nobody]) {
    assert.match(rt.asked[0], /^release 0\.1\.0 -> 0\.1\.1: /)
    assert.deepEqual(visible(rt), [])
  }
  assert.equal(version(dir), '0.1.0')
  assert.ok(!existsSync(join(dir, 'changelog', '0.1.1.md')))
  const yes = runtime(dir, replies(), { answer: null })
  assert.equal(main(['patch', '--yes', '--date', '2026-10-11'], yes, {}), 0)
  assert.deepEqual(yes.asked, [])
  assert.equal(readFileSync(join(dir, 'changelog', '0.1.1.md'), 'utf8'), '# 0.1.1 - 2026-10-11\n\n### Fixed\n\n- A bug.\n')
})

test('the terminal question takes y or yes for a yes and anything else, or no answer at all, for a no', () => {
  const ask = input => spawnSync(process.execPath, ['-e', ASK, 'release? [y/N] '], { input, encoding: 'utf8' })
  assert.equal(ask('y\n').status, 0)
  assert.equal(ask(' YES \n').status, 0)
  assert.equal(ask('n\n').status, 1)
  assert.equal(ask('yep\n').status, 1)
  assert.equal(ask('\n').status, 1)
  const silent = ask('')
  assert.equal(silent.status, 1)
  assert.match(silent.stdout, /release\? \[y\/N\] /)
})

test('main refuses an option it does not know, a second argument, and anything but a release argument, before it runs anything', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const refused = [
    [['patch', '--dryrun'], /unknown option '--dryrun'/],
    [['patch', '-n'], /unknown option '-n'/],
    [['--dry-run=true', 'patch'], /unknown option '--dry-run=true'/],
    [['patch', 'minor'], /expected one argument, got 2: patch minor/],
    [['publish', '--dry-run'], /publish takes no options/],
    [['publish', '--yes'], /publish takes no options/],
    [['publish', '--date', '2026-10-11'], /publish takes no options/],
    [['publish', 'patch'], /expected one argument/],
    [['huge'], /'huge' is not major, minor, patch, x\.y\.z, or publish/],
    [['patch', '--date', 'tomorrow'], /--date must be YYYY-MM-DD/],
    [['patch', '--date'], /--date must be YYYY-MM-DD/],
    [[], /^usage: /],
  ]
  for (const [argv, message] of refused) {
    const rt = runtime(dir, {})
    assert.equal(main(argv, rt, {}), 2, argv.join(' '))
    assert.equal(rt.errors.length, 1, argv.join(' '))
    assert.match(rt.errors[0], message)
    assert.match(rt.errors[0], /usage: |--date must be/)
    assert.deepEqual([...rt.calls, ...rt.logs, ...rt.asked], [], argv.join(' '))
  }
  assert.equal(version(dir), '0.1.0')
})

test('main refuses to run when npm kept --dry-run for itself, and shows the command that works', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const kept = { npm_config_dry_run: 'true' }
  const swallowed = runtime(dir, {})
  assert.equal(main(['patch'], swallowed, kept), 2)
  assert.match(swallowed.errors[0], /npm run release -- patch --dry-run/)
  const local = runtime(dir, {})
  assert.equal(main(['0.2.0', '--local'], local, kept), 2)
  assert.match(local.errors[0], /npm run release -- 0\.2\.0 --dry-run/)
  const publishing = runtime(dir, {})
  assert.equal(main(['publish'], publishing, kept), 2)
  assert.deepEqual([...swallowed.calls, ...local.calls, ...publishing.calls, ...swallowed.asked, ...local.asked], [])
  assert.ok(!existsSync(join(dir, 'changelog', '0.2.0.md')))

  const received = runtime(dir, {})
  assert.equal(main(['patch', '--dry-run'], received, kept), 0)
  assert.equal(received.logs[0], '0.1.0 -> 0.1.1 [dry run]')
  for (const env of [{}, { npm_config_dry_run: '' }, { npm_config_dry_run: 'false' }]) {
    const unset = runtime(dir, {})
    assert.equal(main(['minor', '--dry-run'], unset, env), 0)
    assert.equal(unset.logs[0], '0.1.0 -> 0.2.0 [dry run]')
  }
  assert.deepEqual(received.calls, [])
})

test('release names the version in what it says to run again, so that a second run cannot cut another release', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const waiting = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': NOT_FOUND, 'gh pr list': '[]', 'gh pr create': PR, ...HEAD, ...viewing({ state: 'OPEN', mergeStateStatus: 'BLOCKED' }) })
  assert.throws(() => release('patch', {}, waiting), /did not merge within 30 minutes; run `npm run release -- 0\.1\.1` to keep waiting/)
  const merged = project()
  t.after(() => rmSync(merged, { recursive: true, force: true }))
  const unpublished = runtime(merged, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': NOT_FOUND, 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'MERGED' }) })
  assert.throws(() => release('patch', {}, unpublished), /v0\.1\.1 was not published within 5 minutes.*run `npm run release -- 0\.1\.1`/)
  const stranded = runtime(merged, { ...CLEAN_MAIN, 'gh release view': NOT_FOUND })
  assert.throws(() => release('patch', {}, stranded), /v0\.1\.0 was not published within 5 minutes.*run `npm run release -- 0\.1\.0`/)
})

// The files of the next release, written the way the merged release pull request leaves them.
function cut(dir, next) {
  for (const [file, text] of releaseChanges(readState(dir), version(dir), next, '2026-10-11')) writeFileSync(join(dir, file), text)
  return ''
}

test('release fast-forwards a main that is behind and resumes from what that brings in', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // The pull request for 0.1.1 merged while an earlier run was interrupted, and an entry for the release after it landed too.
  const merged = () => {
    cut(dir, '0.1.1')
    writeFileSync(join(dir, 'changelog', 'unreleased.md'), '# Unreleased\n\n### Added\n\n- Work for the release after this one.\n')
    return ''
  }
  const rt = runtime(dir, { ...CLEAN_MAIN, 'git rev-list': '2\t0', 'git merge --ff-only origin/main': merged, 'git branch --list release/v0.1.1': '  release/v0.1.1', 'gh release view v0.1.1': [NOT_FOUND, OUT] })
  assert.equal(release('patch', {}, rt), 0)
  assert.ok(rt.calls.indexOf('git merge --ff-only origin/main') > rt.calls.findIndex(c => c.startsWith('git fetch origin main')))
  assert.match(rt.logs[0], /fast-forwarded main over 2 commit\(s\)/)
  assert.match(rt.logs[1], /0\.1\.1 is on main but not published; finishing it/)
  assert.ok(rt.calls.includes('gh workflow run release.yml --ref main'))
  assert.ok(rt.calls.includes('git branch -D release/v0.1.1'))
  assert.ok(!rt.calls.some(c => c.startsWith('gh pr') || c.startsWith('git switch -c')))
  assert.equal(version(dir), '0.1.1')
  assert.ok(!existsSync(join(dir, 'changelog', '0.1.2.md')))

  const published = runtime(dir, { ...CLEAN_MAIN, 'gh release view': OUT })
  assert.equal(release('0.1.1', {}, published), 0)
  assert.equal(published.logs.at(-1), 'v0.1.1 is already published: https://example.test/releases/v0.1.1')
  assert.deepEqual(visible(published), [])
})

test('release refuses a main that is ahead of origin/main or has diverged from it', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const ahead = runtime(dir, { ...CLEAN_MAIN, 'git rev-list': '0\t2' })
  assert.throws(() => release('patch', {}, ahead), /main has 2 commit\(s\) that origin\/main does not/)
  const diverged = runtime(dir, { ...CLEAN_MAIN, 'git rev-list': '3\t1' })
  assert.throws(() => release('patch', {}, diverged), /diverged/)
  assert.ok(![...ahead.calls, ...diverged.calls].some(c => c.startsWith('git merge') || c.startsWith('gh pr') || c.startsWith('gh release')))
})

test('release run on a release branch an interrupted run left says how to get back, and discards nothing', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, { ...CLEAN_MAIN, 'git branch --show-current': 'release/v0.1.1', 'git status': ' M package.json\n?? changelog/0.1.1.md' })
  assert.throws(
    () => release('patch', {}, rt),
    e => {
      for (const line of ['git switch --discard-changes main', 'git clean -f changelog/0.1.1.md', 'git branch -D release/v0.1.1', 'git push origin --delete release/v0.1.1    (only if it was pushed)', 'npm run release -- 0.1.1']) assert.ok(e.message.includes(`\n  ${line}`), line)
      return /this checkout is on release\/v0\.1\.1/.test(e.message) && /`git switch main`, then `npm run release -- 0\.1\.1`/.test(e.message)
    },
  )
  assert.deepEqual(rt.calls, ['git branch --show-current'])
})

test('release reports a release branch left without a pull request, with the commands that delete it, and deletes nothing', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const base = { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': NOT_FOUND, 'gh pr list': '[]' }
  const both = runtime(dir, { ...base, 'git branch --list release/v0.1.1': '  release/v0.1.1', 'git ls-remote --heads origin refs/heads/release/v0.1.1': 'abc123\trefs/heads/release/v0.1.1' })
  assert.throws(() => release('patch', {}, both), /release\/v0\.1\.1 is left over without an open pull request.*run `npm run release -- 0\.1\.1`:\n  git branch -D release\/v0\.1\.1\n  git push origin --delete release\/v0\.1\.1$/s)
  const remote = runtime(dir, { ...base, 'git ls-remote --heads origin refs/heads/release/v0.1.1': 'abc123\trefs/heads/release/v0.1.1' })
  assert.throws(() => release('patch', {}, remote), /:\n  git push origin --delete release\/v0\.1\.1$/)
  for (const rt of [both, remote]) {
    assert.deepEqual(visible(rt), [])
    assert.ok(!rt.calls.some(c => c.startsWith('git branch -D')))
    assert.deepEqual(rt.asked, [])
  }
})

test('release finishes an open release pull request instead of opening a second one, whatever argument it is given', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const spec of ['0.1.1', 'patch', 'minor', '0.3.0', '0.0.1']) {
    const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, OUT], 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'OPEN', mergeStateStatus: 'BLOCKED' }, { state: 'MERGED' }) })
    assert.equal(release(spec, {}, rt), 0, spec)
    assert.deepEqual(visible(rt), [`gh pr merge ${PR} --squash --delete-branch --match-head-commit abc123 --auto`], spec)
    const same = spec === '0.1.1' || spec === 'patch'
    assert.equal(rt.logs.at(same ? -1 : -2), 'published https://example.test/releases/v0.1.1', spec)
    assert.equal(rt.logs[0], same ? `the release pull request for v0.1.1 is open: ${PR}` : `a release pull request for v0.1.1 is already open (${PR}); finishing that release, and nothing is cut for '${spec}'`, spec)
    if (!same) assert.equal(rt.logs.at(-1), `nothing was cut for '${spec}'; ask again now that v0.1.1 is out`, spec)
    assert.equal(rt.asked.length, 1, spec)
    assert.equal(version(dir), '0.1.0', spec)
  }
})

test('resuming a release asks once before it merges or publishes, and says what it will really do', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // What `npm run release minor --local` arrives as, and the version a resumed run would name.
  const resumed = [
    {
      replies: () => ({ ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, OUT], 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'MERGED' }) }),
      finishing: '0.1.1',
      does: `gh pr merge ${PR} --squash --delete-branch --match-head-commit abc123 --auto`,
      questions: { '0.1.1': `finish the release of v0.1.1: merge its open pull request (${PR}) and publish it? [y/N] `, minor: `'minor' is not cut while a release pull request for v0.1.1 is open (${PR}). Finish the release of v0.1.1 instead: merge that pull request and publish it? [y/N] ` },
    },
    {
      replies: () => ({ ...CLEAN_MAIN, 'gh release view': [NOT_FOUND, OUT] }),
      finishing: '0.1.0',
      does: 'gh workflow run release.yml --ref main',
      questions: { '0.1.0': 'publish v0.1.0, which is on main but not published? [y/N] ', minor: "'minor' is not cut while 0.1.0 is on main but not published. Publish v0.1.0 instead? [y/N] " },
    },
  ]
  for (const { replies, finishing, does, questions } of resumed) {
    for (const [spec, question] of Object.entries(questions)) {
      const no = runtime(dir, replies(), { answer: false })
      assert.throws(() => main([spec], no, {}), /stopped at your answer; nothing was cut, merged, or published/, spec)
      const nobody = runtime(dir, replies(), { answer: null })
      assert.throws(() => main([spec], nobody, {}), e => e.message.includes('there is no terminal to ask on') && e.message.endsWith(`npm run release -- ${finishing} --yes`), spec)
      for (const rt of [no, nobody]) {
        assert.deepEqual(rt.asked, [question], spec)
        assert.deepEqual(visible(rt), [], spec)
      }
      const yes = runtime(dir, replies(), { answer: true })
      assert.equal(main([spec], yes, {}), 0, spec)
      assert.deepEqual(yes.asked, [question], spec)
      const flag = runtime(dir, replies(), { answer: null })
      assert.equal(main([spec, '--yes'], flag, {}), 0, spec)
      assert.deepEqual(flag.asked, [], spec)
      for (const rt of [yes, flag]) assert.deepEqual(visible(rt), [does], spec)
    }
  }
  assert.equal(version(dir), '0.1.0')
})

test('release looks for release pull requests from branches of this repository only', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fork = 'https://example.test/pull/66'
  const others = [pullRequest('0.1.1', { url: fork, isCrossRepository: true }), pullRequest('9.9.9', { url: fork, isCrossRepository: true }), { url: fork, headRefName: 'release/v0.1.1' }, pullRequest('0.1.1-rc', { url: fork }), { url: fork, headRefName: 'docs/release/v0.1.1', isCrossRepository: false }]
  const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, OUT], 'gh pr list': JSON.stringify(others), 'gh pr create': PR, ...HEAD, ...viewing({ state: 'MERGED' }) })
  assert.equal(release('patch', {}, rt), 0)
  assert.ok(rt.calls.includes('gh pr list --base main --state open --limit 1000 --json url,headRefName,isCrossRepository'))
  assert.ok(rt.calls.includes('git switch -c release/v0.1.1'))
  assert.ok(rt.calls.some(c => c.startsWith(`gh pr merge ${PR} `)))
  assert.ok(!rt.calls.some(c => c.includes(fork)))
})

test('release refuses to choose between two open release pull requests', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const two = [pullRequest('0.1.1'), pullRequest('0.2.0', { url: 'https://example.test/pull/10' })]
  const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh pr list': JSON.stringify(two) })
  assert.throws(() => release('patch', {}, rt), /2 release pull requests are open.*\n  https:\/\/example\.test\/pull\/9 \(release\/v0\.1\.1\)\n  https:\/\/example\.test\/pull\/10 \(release\/v0\.2\.0\)$/)
  assert.deepEqual([...visible(rt), ...rt.asked], [])
})

test('release stops at once on a draft release instead of waiting for a publish that cannot happen', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const draft = /v0\.1\.\d exists as a draft release \(https:\/\/example\.test\/releases\/untagged-1\).*`gh release delete v0\.1\.\d`, then run `npm run release -- 0\.1\.\d`/
  const unpublished = runtime(dir, { ...CLEAN_MAIN, 'gh release view': DRAFT })
  assert.throws(() => release('patch', {}, unpublished), draft)
  const next = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': DRAFT, 'gh pr list': '[]' })
  assert.throws(() => release('patch', {}, next), draft)
  const open = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': DRAFT, 'gh pr list': OPEN, ...HEAD })
  assert.throws(() => release('patch', {}, open), draft)
  for (const rt of [unpublished, next, open]) {
    assert.deepEqual(visible(rt), [])
    assert.deepEqual(rt.asked, [])
    assert.equal(rt.now(), 0)
  }
  const drafted = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh release view v0.1.1': [NOT_FOUND, NOT_FOUND, DRAFT], 'gh pr list': OPEN, ...HEAD, ...viewing({ state: 'MERGED' }) })
  assert.throws(() => release('patch', {}, drafted), draft)
  assert.ok(drafted.now() < 60_000)
})

test('publish creates the release from the version file, once, and only for a version that was cut', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let notes
  const fresh = runtime(dir, { 'gh release view': NOT_FOUND, 'git rev-parse --is-shallow-repository': 'false', 'git log': 'deadbeef', 'gh release create': args => ((notes = readFileSync(args[args.indexOf('--notes-file') + 1], 'utf8')), 'https://example.test/releases/v0.1.0') }, { answer: null })
  assert.equal(publish(fresh), 0)
  assert.ok(fresh.calls.some(c => c.startsWith('gh release create v0.1.0 --target deadbeef --title v0.1.0 --notes-file ')))
  assert.equal(notes, '### Added\n\n- Everything in 0.1.0.\n')
  assert.deepEqual(fresh.asked, [])

  const again = runtime(dir, { 'gh release view': '{"url":"u"}' })
  assert.equal(publish(again), 0)
  assert.ok(!again.calls.some(c => c.startsWith('gh release create')))

  const uncut = project({ released: [] })
  t.after(() => rmSync(uncut, { recursive: true, force: true }))
  const nothing = runtime(uncut, {})
  assert.equal(publish(nothing), 0)
  assert.deepEqual(nothing.calls, [])
})

test('publish leaves a draft release alone and fails, and explains a refusal that the workflow token causes', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const draft = runtime(dir, { 'gh release view': DRAFT })
  assert.throws(() => publish(draft), /v0\.1\.0 exists as a draft release/)
  assert.deepEqual(draft.calls, ['gh release view v0.1.0 --json url,isDraft'])

  const found = { 'gh release view': NOT_FOUND, 'git rev-parse --is-shallow-repository': 'false', 'git log': 'deadbeef' }
  const refused = runtime(dir, { ...found, 'gh release create': { code: 1, stderr: 'HTTP 403: Resource not accessible by integration (https://api.github.com/repos/o/r/releases)' } })
  assert.throws(() => publish(refused), /gh release create v0\.1\.0 --target deadbeef failed: HTTP 403.*\n.*workflow.*\n.*node scripts\/release\.mjs publish$/)
  const broken = runtime(dir, { ...found, 'gh release create': { code: 1, stderr: 'HTTP 502: Bad Gateway' } })
  assert.throws(() => publish(broken), /failed: HTTP 502: Bad Gateway$/)
  const unadded = runtime(dir, { 'gh release view': NOT_FOUND, 'git rev-parse --is-shallow-repository': 'false' })
  assert.throws(() => publish(unadded), /no commit on this branch adds changelog\/0\.1\.0\.md/)
  assert.ok(!unadded.calls.some(c => c.startsWith('gh release create')))
})

// Real git, for what the table above would only repeat back: which commit added a file, what a
// shallow clone reports, and what a tag on origin points at. No variable of the environment the
// tests run in reaches these commands, nor the configuration of the machine.
const GIT_HOME = mkdtempSync(join(tmpdir(), 'cruise-release-git-'))
writeFileSync(join(GIT_HOME, 'gitconfig'), '')
after(() => rmSync(GIT_HOME, { recursive: true, force: true }))
const GIT_ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: join(GIT_HOME, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Release Test',
  GIT_AUTHOR_EMAIL: 'release@example.test',
  GIT_COMMITTER_NAME: 'Release Test',
  GIT_COMMITTER_EMAIL: 'release@example.test',
}

function git(dir, ...args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_ENV })
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr || r.error}`)
  return r.stdout.replace(/\r/g, '').trim()
}

function commit(dir, message) {
  git(dir, 'add', '--all')
  git(dir, 'commit', '--quiet', '--message', message)
  return git(dir, 'rev-parse', 'HEAD')
}

// The table runtime with git answered by the repository in `dir`.
function gitRuntime(dir, replies = {}) {
  const rt = runtime(dir, replies)
  const table = rt.run
  rt.run = (command, args) => {
    if (command !== 'git') return table(command, args)
    rt.calls.push(`git ${args.join(' ')}`)
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_ENV })
    return { code: r.status ?? 1, stdout: (r.stdout ?? '').replace(/\r/g, '').trim(), stderr: (r.stderr ?? String(r.error ?? '')).trim() }
  }
  return rt
}

// A checkout whose main released 0.1.1 in one commit and moved on in another, pushed to a bare origin.
function repository(t) {
  const dir = project()
  const origin = mkdtempSync(join(tmpdir(), 'cruise-release-origin-'))
  t.after(() => {
    for (const d of [dir, origin]) rmSync(d, { recursive: true, force: true, maxRetries: 3 })
  })
  git(dir, 'init', '--quiet', '--initial-branch', 'main')
  commit(dir, 'chore: release v0.1.0')
  cut(dir, '0.1.1')
  const released = commit(dir, 'chore: release v0.1.1')
  writeFileSync(join(dir, 'README.md'), 'Work that landed after the release.\n')
  const head = commit(dir, 'docs: later work')
  git(origin, 'init', '--quiet', '--bare', '--initial-branch', 'main')
  git(dir, 'remote', 'add', 'origin', origin)
  git(dir, 'push', '--quiet', 'origin', 'main')
  return { dir, origin, released, head }
}

const PUBLISHING = { 'gh release view': NOT_FOUND, 'gh release create': 'https://example.test/releases/v0.1.1' }
const created = rt => rt.calls.find(c => c.startsWith('gh release create'))

test('publish tags the commit that added the version file, not the commit a retry runs on', t => {
  const { dir, released, head } = repository(t)
  assert.notEqual(released, head)
  const rt = gitRuntime(dir, PUBLISHING)
  assert.equal(publish(rt), 0)
  assert.ok(created(rt).startsWith(`gh release create v0.1.1 --target ${released} --title v0.1.1 `), created(rt))
})

test('releaseCommit is the latest commit on the branch that added the file, and a merge when a merge brought it in', t => {
  const { dir, released } = repository(t)
  assert.equal(releaseCommit(gitRuntime(dir), '0.1.1'), released)
  assert.throws(() => releaseCommit(gitRuntime(dir), '0.1.2'), /no commit on this branch adds changelog\/0\.1\.2\.md/)

  const text = readFileSync(join(dir, 'changelog', '0.1.1.md'), 'utf8')
  rmSync(join(dir, 'changelog', '0.1.1.md'))
  commit(dir, 'chore: take the release back')
  writeFileSync(join(dir, 'changelog', '0.1.1.md'), text)
  const again = commit(dir, 'chore: release v0.1.1 again')
  assert.equal(releaseCommit(gitRuntime(dir), '0.1.1'), again)

  git(dir, 'switch', '--quiet', '--create', 'release/v0.1.2')
  writeFileSync(join(dir, 'changelog', 'unreleased.md'), UNRELEASED)
  cut(dir, '0.1.2')
  const side = commit(dir, 'chore: release v0.1.2')
  git(dir, 'switch', '--quiet', 'main')
  git(dir, 'merge', '--quiet', '--no-ff', '--message', 'Merge release/v0.1.2', 'release/v0.1.2')
  const merged = git(dir, 'rev-parse', 'HEAD')
  assert.notEqual(merged, side)
  assert.equal(releaseCommit(gitRuntime(dir), '0.1.2'), merged)
})

test('publish refuses a shallow clone, where git reports every file as added by the one commit it has', t => {
  const { origin, released, head } = repository(t)
  const shallow = mkdtempSync(join(tmpdir(), 'cruise-release-shallow-'))
  t.after(() => rmSync(shallow, { recursive: true, force: true, maxRetries: 3 }))
  git(shallow, 'clone', '--quiet', '--depth', '1', pathToFileURL(origin).href, '.')
  assert.equal(git(shallow, 'log', '--first-parent', '--diff-filter=A', '--format=%H', 'HEAD', '--', 'changelog/0.1.1.md'), head)
  assert.notEqual(head, released)
  const rt = gitRuntime(shallow, PUBLISHING)
  assert.throws(() => publish(rt), /this clone is shallow, so the commit that added changelog\/0\.1\.1\.md cannot be found.*fetch-depth: 0/)
  assert.equal(created(rt), undefined)
})

test('publish carries on with a tag that is already on the release commit, annotated or not, and refuses one that is elsewhere', t => {
  const { dir, released, head } = repository(t)
  assert.equal(tagCommit(gitRuntime(dir), 'v0.1.1'), null)
  const tagged = (commitish, ...annotation) => {
    git(dir, 'tag', '--force', ...annotation, 'v0.1.1', commitish)
    git(dir, 'push', '--quiet', '--force', 'origin', 'refs/tags/v0.1.1')
    git(dir, 'tag', '--delete', 'v0.1.1')
  }
  for (const annotation of [[], ['--annotate', '--message', 'v0.1.1']]) {
    tagged(released, ...annotation)
    assert.equal(tagCommit(gitRuntime(dir), 'v0.1.1'), released)
    const right = gitRuntime(dir, PUBLISHING)
    assert.equal(publish(right), 0)
    assert.ok(created(right).startsWith(`gh release create v0.1.1 --target ${released} `))

    tagged(head, ...annotation)
    assert.equal(tagCommit(gitRuntime(dir), 'v0.1.1'), head)
    const wrong = gitRuntime(dir, PUBLISHING)
    assert.throws(() => publish(wrong), new RegExp(`tag v0\\.1\\.1 already exists on ${head}, but changelog/0\\.1\\.1\\.md was added in ${released}; nothing was published`))
    assert.equal(created(wrong), undefined)
  }
  // A tag whose name only ends the same way is another tag.
  git(dir, 'push', '--quiet', 'origin', '--delete', 'refs/tags/v0.1.1')
  git(dir, 'push', '--quiet', 'origin', `${head}:refs/tags/old/v0.1.1`)
  assert.equal(tagCommit(gitRuntime(dir), 'v0.1.1'), null)
})

test('release fast-forwards a real main that is behind origin/main, and refuses one that is ahead or has diverged', t => {
  const { dir, released, head } = repository(t)
  git(dir, 'reset', '--quiet', '--hard', released)
  const behind = gitRuntime(dir, { 'gh release view': OUT })
  assert.equal(release('0.1.1', {}, behind), 0)
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head)
  assert.deepEqual(behind.logs, ['fast-forwarded main over 1 commit(s) from origin/main', 'v0.1.1 is already published: https://example.test/releases/v0.1.1'])

  writeFileSync(join(dir, 'README.md'), 'Work that was never pushed.\n')
  const ahead = commit(dir, 'docs: local work')
  assert.throws(() => release('0.1.1', {}, gitRuntime(dir, { 'gh release view': OUT })), /main has 1 commit\(s\) that origin\/main does not/)
  assert.equal(git(dir, 'rev-parse', 'HEAD'), ahead)

  git(dir, 'reset', '--quiet', '--hard', released)
  writeFileSync(join(dir, 'README.md'), 'Work that was never pushed.\n')
  const diverged = commit(dir, 'docs: local work')
  assert.throws(() => release('0.1.1', {}, gitRuntime(dir, { 'gh release view': OUT })), /main and origin\/main have diverged/)
  assert.equal(git(dir, 'rev-parse', 'HEAD'), diverged)
})

test('the commands release gives for a run interrupted on its release branch leave a clean main and no branch', t => {
  const { dir, origin } = repository(t)
  // Where an interruption during the checks leaves the checkout: on the branch, files written, some staged.
  const interrupted = pushed => {
    git(dir, 'switch', '--quiet', '--create', 'release/v0.1.2')
    writeFileSync(join(dir, 'changelog', 'unreleased.md'), UNRELEASED)
    if (pushed) {
      commit(dir, 'docs: an entry')
      git(dir, 'push', '--quiet', 'origin', 'release/v0.1.2')
    }
    cut(dir, '0.1.2')
    git(dir, 'add', 'package.json')
  }
  for (const pushed of [false, true]) {
    interrupted(pushed)
    let message
    assert.throws(() => release('patch', {}, gitRuntime(dir)), e => Boolean((message = e.message)))
    assert.notEqual(git(dir, 'status', '--porcelain'), '')
    const commands = message.split('\n').filter(l => l.startsWith('  git ')).map(l => l.trim())
    assert.equal(commands.length, 4)
    for (const command of commands) {
      if (!pushed && command.endsWith('(only if it was pushed)')) continue
      git(dir, ...command.replace(/\s+\(only if it was pushed\)$/, '').split(' ').slice(1))
    }
    assert.equal(git(dir, 'branch', '--show-current'), 'main')
    assert.equal(git(dir, 'status', '--porcelain'), '')
    assert.equal(git(dir, 'branch', '--list', 'release/v0.1.2'), '')
    assert.equal(git(origin, 'branch', '--list', 'release/v0.1.2'), '')
  }
})

// A checkout with a shipped file, an unreleased entry, and this repository's scripts, so
// that the command reads a real diff. `change` makes the branch's commit, and main then moves on.
function gate(t, change, { skip = '', behind = () => {} } = {}) {
  const { dir } = repository(t)
  const at = (...path) => join(dir, ...path)
  mkdirSync(at('scripts'))
  for (const name of ['check-release.mjs', 'release.mjs']) copyFileSync(fileURLToPath(new URL(`../../scripts/${name}`, import.meta.url)), at('scripts', name))
  mkdirSync(at('src'))
  writeFileSync(at('src', 'cli.mjs'), 'export const one = 1\nexport const two = 2\nexport const three = 3\n')
  writeFileSync(at('changelog', 'unreleased.md'), UNRELEASED)
  commit(dir, 'feat: work that is not released yet')
  git(dir, 'switch', '--quiet', '--create', 'work')
  change(at)
  commit(dir, 'feat: the pull request')
  git(dir, 'switch', '--quiet', 'main')
  behind(at)
  git(dir, 'add', '--all')
  git(dir, 'commit', '--quiet', '--allow-empty', '--message', 'feat: main moves on')
  git(dir, 'switch', '--quiet', 'work')
  const { GITHUB_ACTIONS, ...env } = GIT_ENV
  const r = spawnSync(process.execPath, ['scripts/check-release.mjs', '--base', 'main'], { cwd: dir, encoding: 'utf8', env: { ...env, SKIP_CHANGELOG: skip } })
  return { code: r.status, errors: r.stderr.replace(/\r/g, '').split('\n').filter(Boolean) }
}

const PASS = { code: 0, errors: [] }
const ship = at => writeFileSync(at('src', 'cli.mjs'), 'export const one = 2\n')
const entry = (at, text) => writeFileSync(at('changelog', 'unreleased.md'), `${UNRELEASED}- ${text}\n`)
const reword = at => writeFileSync(at('changelog', '0.1.0.md'), `${readFileSync(at('changelog', '0.1.0.md'), 'utf8')}- More.\n`)

test('the gate reads entries and released files from a real diff, and skip-changelog waives both rules', t => {
  assert.deepEqual(gate(t, at => (ship(at), entry(at, 'The pull request.'))), PASS)
  const both = gate(t, at => (ship(at), reword(at)))
  assert.equal(both.code, 1)
  assert.equal(both.errors.length, 2)
  assert.match(both.errors[0], /^error: 1 shipped file/)
  assert.match(both.errors[1], /^error: changelog\/0\.1\.0\.md .*modified/)
  assert.deepEqual(gate(t, at => (ship(at), reword(at)), { skip: '1' }), PASS)
})

test('the gate sees a shipped file that moved elsewhere or has a name git would quote, and a renamed release file', t => {
  const moved = gate(t, at => renameSync(at('src', 'cli.mjs'), at('cli.mjs')))
  assert.equal(moved.code, 1)
  assert.match(moved.errors.join('\n'), /^error: 1 shipped file.*src\/cli\.mjs/)
  assert.match(gate(t, at => writeFileSync(at('src', 'é.mjs'), '')).errors.join('\n'), /^error: 1 shipped file/)
  const renamed = gate(t, at => renameSync(at('changelog', '0.1.0.md'), at('changelog', 'first.md')))
  assert.equal(renamed.code, 1)
  assert.match(renamed.errors.join('\n'), /^error: changelog\/0\.1\.0\.md .*deleted or renamed/)
})

test('the gate compares with the merge base, so a branch that is behind answers only for its own changes', t => {
  const elsewhere = at => {
    ship(at)
    entry(at, 'The work on main.')
    reword(at)
  }
  assert.deepEqual(gate(t, at => writeFileSync(at('README.md'), 'Only the docs.\n'), { behind: elsewhere }), PASS)
  // The release that main cut meanwhile neither lowers this branch's version nor takes its entry away.
  assert.deepEqual(gate(t, at => (ship(at), entry(at, 'The pull request.')), { behind: at => cut(at(), '0.1.2') }), PASS)
  // An entry that the branch had from the start is not new because main has released it since.
  assert.match(gate(t, ship, { behind: at => cut(at(), '0.1.2') }).errors.join('\n'), /^error: 1 shipped file/)
})

test('the gate passes the pull request a release opens, and its revert only with skip-changelog', t => {
  assert.deepEqual(gate(t, at => cut(at(), '0.1.2')), PASS)
  // Back to what main was before it released 0.1.1: one version lower, with the entries put back.
  const revert = at => {
    for (const file of ['.claude-plugin/plugin.json', 'package.json', 'package-lock.json']) writeFileSync(at(file), readFileSync(at(file), 'utf8').replaceAll('0.1.1', '0.1.0'))
    writeFileSync(at('CHANGELOG.md'), readFileSync(at('CHANGELOG.md'), 'utf8').replace(/^- \[0\.1\.1\].*\n/m, ''))
    rmSync(at('changelog', '0.1.1.md'))
  }
  assert.match(gate(t, revert).errors.join('\n'), /changelog\/0\.1\.1\.md .*deleted or renamed/)
  assert.deepEqual(gate(t, revert, { skip: '1' }), PASS)
})
