#!/usr/bin/env node
// Checks that the manifests, the changelog, and (for a pull request) the diff agree on
// versioning: every manifest carries one version, the newest file under changelog/ is for
// that version and CHANGELOG.md lists it, a change to shipped files comes with a new entry in
// changelog/unreleased.md, the changelog file of a released version stays as it is, and a
// version bump comes with its own file and no entries left over.
//
//   node scripts/check-release.mjs [--base <git ref>]
//
// The diff is the one a pull request shows: HEAD against its merge base with the given ref.
// SKIP_CHANGELOG=1 waives the changelog-entry rule and the released-file rule for one run (CI
// sets it from the `skip-changelog` label). Pure helpers are exported for the unit tests.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CHANGELOG_DIR, INDEX, LOCK, PACKAGE, PLUGIN, UNRELEASED, compareVersions, hasEntries, indexLists, isEntry, readState, releaseFile, root } from './release.mjs'

// Paths whose change ships to a user of the plugin, so a pull request touching them owes a changelog entry.
const SHIPPED = [/^(src|bin|skills|agents)\//, /^hooks\/(?!.*\.test\.tsx?$)/, /^\.claude-plugin\/plugin\.json$/, /^types\/index\.d\.ts$/]

export const isShipped = path => SHIPPED.some(re => re.test(path.replace(/\\/g, '/')))

export function checkManifests({ plugin, pkg, lock }) {
  const errors = []
  const version = plugin.version
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) errors.push(`${PLUGIN} version '${version}' is not x.y.z`)
  if (pkg.version !== version) errors.push(`${PACKAGE} is ${pkg.version} but ${PLUGIN} is ${version}`)
  if (lock && lock.version !== version) errors.push(`${LOCK} is ${lock.version} but ${PLUGIN} is ${version}`)
  if (lock && lock.packages?.['']?.version !== version) errors.push(`${LOCK} root package is ${lock.packages?.['']?.version} but ${PLUGIN} is ${version}`)
  return errors
}

// `unreleased` is the text of changelog/unreleased.md (null when missing), `released` the
// versions with a file of their own, newest first, and `index` the text of CHANGELOG.md.
export function checkChangelog({ unreleased, released, index }, version) {
  const errors = []
  if (unreleased == null) errors.push(`${UNRELEASED} is missing`)
  const newest = released[0]
  if (newest && newest !== version) {
    errors.push(
      compareVersions(newest, version) > 0
        ? `${releaseFile(newest)} exists but the manifests say ${version}; bump them with scripts/release.mjs`
        : `the manifests say ${version} but the newest file under ${CHANGELOG_DIR}/ is for ${newest}; cut the release with scripts/release.mjs`,
    )
  }
  for (const v of released) if (!indexLists(index, v)) errors.push(`${INDEX} does not list ${releaseFile(v)}`)
  return errors
}

const RELEASED_FILE = new RegExp(`^${CHANGELOG_DIR}/\\d+\\.\\d+\\.\\d+\\.md$`)

// The wording of each entry, so that an entry whose whitespace or bullet changed is the same entry.
const entries = text =>
  (text ?? '')
    .split('\n')
    .filter(isEntry)
    .map(line => line.replace(/^\s*[-*]\s+/, '').trim().replace(/\s+/g, ' '))

// Rules over a pull request's diff against its base. `changes` is one { status, path } per file
// with git's status letter and a rename as its D and its A, `baseUnreleased` and `unreleased`
// are the texts of changelog/unreleased.md on either side (null when missing), and `notes` is
// the text of the changelog file for `version` (null when missing).
export function checkDiff({ changes, baseVersion, version, baseUnreleased, unreleased, notes, released, skip = false }) {
  const errors = []
  const files = changes.map(({ status, path }) => ({ status, path: path.replace(/\\/g, '/') }))
  // A revert of a release moves the version down, and puts its entries back.
  const raised = compareVersions(version, baseVersion) > 0
  // A release moves the entries into its own file, and that file answers for the version bump.
  const cut = raised && files.some(f => f.status === 'A' && f.path === releaseFile(version))
  const known = new Set(entries(baseUnreleased))
  const added = [...entries(unreleased), ...(cut ? entries(notes) : [])].some(e => !known.has(e))
  const shipped = files.map(f => f.path).filter(p => isShipped(p) && !(cut && p === PLUGIN))
  if (shipped.length > 0 && !added && !skip) {
    errors.push(`${shipped.length} shipped file(s) changed without a new or reworded entry in ${UNRELEASED} (${shipped.slice(0, 3).join(', ')}${shipped.length > 3 ? ', ...' : ''}); add one, or label the pull request skip-changelog if it owes none`)
  }
  for (const { status, path } of files) {
    if (status === 'A' || !RELEASED_FILE.test(path) || skip) continue
    errors.push(`${path} is the changelog of a released version and was ${status === 'D' ? 'deleted or renamed' : 'modified'}; new work goes in ${UNRELEASED}. To correct released notes or revert a release, label the pull request skip-changelog`)
  }
  if (baseVersion !== version && !released.includes(version)) errors.push(`the version moved ${baseVersion} -> ${version} but there is no ${releaseFile(version)}`)
  if (raised && hasEntries(unreleased ?? '')) errors.push(`the version moved to ${version} but ${UNRELEASED} still has entries`)
  return errors
}

function git(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`)
  return r.stdout.replace(/\r/g, '')
}

// What checkDiff needs to know from git. Renames are off because git would name only the new
// path, and -z because it would quote a path that is not plain ASCII.
function readDiff(base, version) {
  const from = git(['merge-base', base, 'HEAD']).trim()
  const show = path => (git(['ls-tree', '--name-only', from, '--', path]) ? git(['show', `${from}:${path}`]) : null)
  const fields = git(['diff', '--name-status', '--no-renames', '-z', from, 'HEAD']).split('\0')
  const changes = []
  for (let i = 0; i + 1 < fields.length; i += 2) changes.push({ status: fields[i], path: fields[i + 1] })
  const plugin = show(PLUGIN)
  return { changes, baseVersion: plugin === null ? version : JSON.parse(plugin).version, baseUnreleased: show(UNRELEASED) }
}

export function main(argv) {
  const at = argv.indexOf('--base')
  const base = at >= 0 ? argv[at + 1] : undefined
  if (at >= 0 && !base) {
    console.error('usage: node scripts/check-release.mjs [--base <git ref>]')
    return 2
  }
  const state = readState(root)
  const plugin = JSON.parse(state.plugin)
  const lock = state.lock ? JSON.parse(state.lock) : undefined
  const errors = [...checkManifests({ plugin, pkg: JSON.parse(state.pkg), lock }), ...checkChangelog(state, plugin.version)]
  if (base) {
    const file = join(root, releaseFile(plugin.version))
    errors.push(
      ...checkDiff({
        ...readDiff(base, plugin.version),
        version: plugin.version,
        unreleased: state.unreleased,
        notes: existsSync(file) ? readFileSync(file, 'utf8') : null,
        released: state.released,
        skip: Boolean(process.env.SKIP_CHANGELOG),
      }),
    )
  }
  for (const e of errors) console.error(process.env.GITHUB_ACTIONS ? `::error::${e}` : `error: ${e}`)
  if (errors.length === 0) console.log(`release check ok: version ${plugin.version}${base ? `, diff against ${base}` : ''}`)
  return errors.length === 0 ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(`check-release: ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  }
}
