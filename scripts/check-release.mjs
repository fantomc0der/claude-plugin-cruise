#!/usr/bin/env node
// Checks that the manifests, the changelog, and (for a pull request) the diff agree on
// versioning: every manifest carries one version, the newest file under changelog/ is for
// that version and CHANGELOG.md lists it, a change to shipped files comes with an entry in
// changelog/unreleased.md, and a version bump comes with its own file and no entries left over.
//
//   node scripts/check-release.mjs [--base <git ref>]
//
// SKIP_CHANGELOG=1 waives the changelog-entry rule for one run (CI sets it from the
// `skip-changelog` label). Pure helpers are exported for the unit tests.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CHANGELOG_DIR, INDEX, LOCK, PACKAGE, PLUGIN, UNRELEASED, compareVersions, hasEntries, indexLists, readState, releaseFile, root } from './release.mjs'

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

// Rules over a pull request's diff against its base.
export function checkDiff({ changed, baseVersion, version, unreleased, released, skip = false }) {
  const errors = []
  const files = changed.map(p => p.replace(/\\/g, '/'))
  const shipped = files.filter(isShipped)
  const touchedChangelog = files.some(f => f.startsWith(`${CHANGELOG_DIR}/`))
  if (shipped.length > 0 && !touchedChangelog && !skip) {
    errors.push(`${shipped.length} shipped file(s) changed without an entry in ${UNRELEASED} (${shipped.slice(0, 3).join(', ')}${shipped.length > 3 ? ', ...' : ''}); add one or label the pull request skip-changelog`)
  }
  if (baseVersion !== version) {
    if (!released.includes(version)) errors.push(`the version moved ${baseVersion} -> ${version} but there is no ${releaseFile(version)}`)
    if (hasEntries(unreleased ?? '')) errors.push(`the version moved to ${version} but ${UNRELEASED} still has entries`)
  }
  return errors
}

function git(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`)
  return r.stdout.replace(/\r/g, '')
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
    const changed = git(['diff', '--name-only', `${base}...HEAD`]).split('\n').filter(Boolean)
    let baseVersion = plugin.version
    try {
      baseVersion = JSON.parse(git(['show', `${base}:${PLUGIN}`])).version
    } catch {
      // No plugin manifest at the base: nothing to compare the version against.
    }
    errors.push(...checkDiff({ changed, baseVersion, version: plugin.version, unreleased: state.unreleased, released: state.released, skip: Boolean(process.env.SKIP_CHANGELOG) }))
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
