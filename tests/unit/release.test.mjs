import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addToIndex, body, bump, cutUnreleased, publish, release, releasedVersions, setVersion } from '../../scripts/release.mjs'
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

test('checkDiff wants a changelog entry with shipped changes unless skipped', () => {
  const base = { baseVersion: '0.1.0', version: '0.1.0', unreleased: UNRELEASED, released: ['0.1.0'] }
  assert.deepEqual(checkDiff({ ...base, changed: ['README.md'] }), [])
  assert.deepEqual(checkDiff({ ...base, changed: ['src/cli.mjs', 'changelog/unreleased.md'] }), [])
  assert.match(checkDiff({ ...base, changed: ['src/cli.mjs'] })[0], /without an entry in changelog\/unreleased\.md/)
  assert.match(checkDiff({ ...base, changed: ['src/cli.mjs', 'CHANGELOG.md'] })[0], /without an entry/)
  assert.deepEqual(checkDiff({ ...base, changed: ['src/cli.mjs'], skip: true }), [])
})

test('checkDiff wants a file for the version and no entries left over when the version moves', () => {
  const changed = ['.claude-plugin/plugin.json', 'package.json', 'package-lock.json', 'changelog/0.1.1.md', 'changelog/unreleased.md', 'CHANGELOG.md']
  assert.deepEqual(checkDiff({ changed, baseVersion: '0.1.0', version: '0.1.1', unreleased: '# Unreleased\n', released: ['0.1.1', '0.1.0'] }), [])
  const errors = checkDiff({ changed, baseVersion: '0.1.0', version: '0.1.1', unreleased: UNRELEASED, released: ['0.1.0'] })
  assert.equal(errors.length, 2)
  assert.match(errors[0], /there is no changelog\/0\.1\.1\.md/)
  assert.match(errors[1], /still has entries/)
})

// A checkout with one released version, and a runtime that answers git, gh, npm and node from
// a table: the first key a command line starts with wins, and a list is consumed one reply a call.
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

function runtime(dir, replies) {
  const calls = []
  const logs = []
  let clock = 0
  const rt = {
    dir,
    calls,
    logs,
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
  }
  return rt
}

const CLEAN_MAIN = { 'git status': '', 'git branch --show-current': 'main', 'git rev-list': '0\t0' }
const NOT_FOUND = { code: 1, stderr: 'release not found' }
const OUT = JSON.stringify({ url: 'https://example.test/releases/v0.1.1', isDraft: false })

test('release opens the pull request, turns on auto-merge, waits for it, and reports the published release', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, {
    ...CLEAN_MAIN,
    'gh release view v0.1.0': OUT,
    'gh release view v0.1.1': [NOT_FOUND, OUT],
    'gh pr list': '[]',
    'gh pr create': 'https://example.test/pull/9',
    'gh pr view https://example.test/pull/9 --json headRefOid': JSON.stringify({ headRefOid: 'abc123' }),
    'gh pr view https://example.test/pull/9 --json state': [JSON.stringify({ state: 'OPEN', mergeStateStatus: 'BLOCKED', statusCheckRollup: [{ name: 'check', status: 'IN_PROGRESS' }] }), JSON.stringify({ state: 'MERGED' })],
  })
  assert.equal(release('patch', { date: '2026-10-11' }, rt), 0)
  assert.equal(JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')).version, '0.1.1')
  assert.equal(JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')).packages[''].version, '0.1.1')
  assert.equal(readFileSync(join(dir, 'changelog', '0.1.1.md'), 'utf8'), '# 0.1.1 - 2026-10-11\n\n### Fixed\n\n- A bug.\n')
  assert.equal(readFileSync(join(dir, 'changelog', 'unreleased.md'), 'utf8'), '# Unreleased\n')
  assert.match(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), /- \[0\.1\.1\]\(changelog\/0\.1\.1\.md\), 2026-10-11\n- \[0\.1\.0\]/)
  const order = ['git switch -c release/v0.1.1', 'node scripts/check-release.mjs', 'npm test', 'git commit -m chore: release v0.1.1', 'git push -u origin release/v0.1.1', 'gh pr create', 'gh pr merge https://example.test/pull/9 --squash --delete-branch --match-head-commit abc123 --auto', 'git pull --ff-only origin main']
  const at = order.map(o => rt.calls.findIndex(c => c.startsWith(o)))
  assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1])), `${at}`)
  assert.match(rt.calls.find(c => c.startsWith('gh pr create')), /### Fixed\n\n- A bug\./)
  assert.equal(rt.logs.at(-1), 'published https://example.test/releases/v0.1.1')
})

test('release undoes its branch and files when a check fails before the pull request exists', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rt = runtime(dir, { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh pr list': '[]', 'npm test': { code: 1, stderr: '1 failing' } })
  assert.throws(() => release('patch', {}, rt), /npm test failed: 1 failing/)
  assert.ok(!existsSync(join(dir, 'changelog', '0.1.1.md')))
  assert.ok(rt.calls.some(c => c.startsWith('git restore --staged --worktree')))
  assert.ok(rt.calls.includes('git branch -D release/v0.1.1'))
  assert.ok(!rt.calls.some(c => c.startsWith('gh pr create') || c.startsWith('git push')))
})

test('release stops when a check fails on the pull request, and refuses a dirty tree or another branch', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const failing = JSON.stringify({ state: 'OPEN', mergeStateStatus: 'BLOCKED', statusCheckRollup: [{ name: 'check (ubuntu-latest)', status: 'COMPLETED', conclusion: 'FAILURE' }] })
  const open = { ...CLEAN_MAIN, 'gh release view v0.1.0': OUT, 'gh pr list': JSON.stringify([{ url: 'https://example.test/pull/9' }]), 'gh pr view https://example.test/pull/9 --json headRefOid': JSON.stringify({ headRefOid: 'abc123' }), 'gh pr view https://example.test/pull/9 --json state': failing }
  assert.throws(() => release('patch', {}, runtime(dir, open)), /check "check \(ubuntu-latest\)" ended FAILURE/)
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
    'gh pr list': JSON.stringify([{ url: 'https://example.test/pull/9' }]),
    'gh pr view https://example.test/pull/9 --json headRefOid': JSON.stringify({ headRefOid: 'abc123' }),
    'gh pr merge': args => (args.includes('--auto') ? { code: 1, stderr: 'auto merge is not allowed for this repository' } : ''),
    'gh pr view https://example.test/pull/9 --json state': [JSON.stringify({ state: 'OPEN', mergeStateStatus: 'CLEAN' }), JSON.stringify({ state: 'MERGED' })],
  })
  assert.equal(release('patch', {}, rt), 0)
  assert.ok(rt.calls.includes('gh pr merge https://example.test/pull/9 --squash --delete-branch --match-head-commit abc123'))
  assert.ok(!rt.calls.some(c => c.startsWith('git switch -c')))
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
    assert.equal(JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')).version, '0.1.0', spec)
  }
})

test('release does nothing for the current version once it is out, and cuts the next one when asked', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const out = runtime(dir, { ...CLEAN_MAIN, 'gh release view': OUT })
  assert.equal(release('0.1.0', {}, out), 0)
  assert.ok(!out.calls.some(c => c.startsWith('gh workflow') || c.startsWith('gh pr')))
  assert.match(out.logs.at(-1), /already published/)
  const next = runtime(dir, {
    ...CLEAN_MAIN,
    'gh release view v0.1.0': OUT,
    'gh release view v0.1.1': [NOT_FOUND, OUT],
    'gh pr list': JSON.stringify([{ url: 'https://example.test/pull/9' }]),
    'gh pr view https://example.test/pull/9 --json headRefOid': JSON.stringify({ headRefOid: 'abc123' }),
    'gh pr view https://example.test/pull/9 --json state': JSON.stringify({ state: 'MERGED' }),
  })
  assert.equal(release('patch', {}, next), 0)
  assert.ok(!next.calls.some(c => c.startsWith('gh workflow')))
  assert.equal(next.logs.at(-1), 'published https://example.test/releases/v0.1.1')
})

test('release --dry-run and --local touch neither git nor GitHub', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dry = runtime(dir, {})
  assert.equal(release('minor', { dryRun: true }, dry), 0)
  assert.ok(!existsSync(join(dir, 'changelog', '0.2.0.md')))
  const local = runtime(dir, {})
  assert.equal(release('minor', { local: true, date: '2026-10-11' }, local), 0)
  assert.ok(existsSync(join(dir, 'changelog', '0.2.0.md')))
  assert.deepEqual([...dry.calls, ...local.calls], [])
})

test('publish creates the release from the version file, once, and only for a version that was cut', t => {
  const dir = project()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let notes
  const fresh = runtime(dir, { 'gh release view': NOT_FOUND, 'gh release create': args => ((notes = readFileSync(args[args.indexOf('--notes-file') + 1], 'utf8')), 'https://example.test/releases/v0.1.0') })
  assert.equal(publish(fresh, 'deadbeef'), 0)
  assert.ok(fresh.calls.some(c => c.startsWith('gh release create v0.1.0 --target deadbeef --title v0.1.0 --notes-file ')))
  assert.equal(notes, '### Added\n\n- Everything in 0.1.0.\n')

  const again = runtime(dir, { 'gh release view': '{"url":"u"}' })
  assert.equal(publish(again, 'deadbeef'), 0)
  assert.ok(!again.calls.some(c => c.startsWith('gh release create')))

  const uncut = project({ released: [] })
  t.after(() => rmSync(uncut, { recursive: true, force: true }))
  const nothing = runtime(uncut, {})
  assert.equal(publish(nothing, 'deadbeef'), 0)
  assert.deepEqual(nothing.calls, [])
})
