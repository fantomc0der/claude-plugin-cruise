import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { root } from './helpers.mjs'

// Runs the sweep script of dependabot-auto-merge.yml, taken from the workflow file as the
// runner would run it, against canned API responses. `gh` is a stand-in that serves the
// files a scenario wrote and logs every call, so a test can say exactly what was changed.

const REPO = 'fantomc0der/claude-plugin-cruise'
const workflow = readFileSync(join(root, '.github', 'workflows', 'dependabot-auto-merge.yml'), 'utf8').replace(/\r\n/g, '\n')

function sweepScript() {
  const lines = workflow.split('\n')
  const at = lines.findIndex(l => /^\s*run: \|\s*$/.test(l))
  assert.notEqual(at, -1, 'the workflow has a run block')
  const indent = lines[at].search(/\S/) + 2
  const body = []
  for (const l of lines.slice(at + 1)) {
    if (l.trim() !== '' && l.search(/\S/) < indent) break
    body.push(l.slice(indent))
  }
  return body.join('\n')
}

const GH = `#!/usr/bin/env bash
set -euo pipefail
dir=$GH_STUB_DIR
printf '%s\\n' "$*" >>"$dir/calls.log"
filter=.
method=GET
args=()
while [ $# -gt 0 ]; do
  case $1 in
    --jq) filter=$2; shift 2 ;;
    -X) method=$2; shift 2 ;;
    -f | --repo | --app | --state | --base | --limit | --json | --match-head-commit) shift 2 ;;
    --paginate | --silent | --squash | --auto) shift ;;
    -*) echo "gh stand-in: unexpected flag $1" >&2; exit 2 ;;
    *) args+=("$1"); shift ;;
  esac
done
serve() {
  if [ ! -f "$dir/$1.json" ]; then
    echo "gh: Not Found (HTTP 404)" >&2
    exit 1
  fi
  # jq for Windows ends its lines with a carriage return, which gh never prints.
  jq -r "$filter" "$dir/$1.json" | tr -d '\\r'
}
refuse() {
  if [ -f "$dir/$1.fail" ]; then
    echo "gh: refused (HTTP 422)" >&2
    exit 1
  fi
}
case "\${args[0]} \${args[1]}" in
  "pr list") serve list ;;
  "pr merge")
    refuse "merge-\${args[2]}"
    # What gh does with --auto when nothing is left to wait for: it merges, and main moves.
    if [ -f "$dir/merge-\${args[2]}.now" ]; then
      pull=$dir/pulls-\${args[2]}.json
      sha=$(jq -r '.head.sha' "$pull" | tr -d '\\r')
      jq '.state = "closed" | .merged = true' "$pull" >"$pull.new"
      mv "$pull.new" "$pull"
      echo '{"behind_by":1}' >"$dir/compare-main...$sha.json"
      echo >"$dir/pulls-\${args[2]}-update-branch.fail"
    fi
    ;;
  "api repos/$REPO/"*)
    name=\${args[1]#"repos/$REPO/"}
    name=\${name//\\//-}
    if [ "$method" = GET ]; then serve "$name"; else refuse "$name"; fi
    ;;
  *) echo "gh stand-in: unexpected call $*" >&2; exit 2 ;;
esac
`

const stubDir = mkdtempSync(join(tmpdir(), 'cruise-gh-'))
writeFileSync(join(stubDir, 'gh'), GH)
chmodSync(join(stubDir, 'gh'), 0o755)
const scriptFile = join(stubDir, 'sweep.sh')
writeFileSync(scriptFile, sweepScript())
const probeFile = join(stubDir, 'probe.sh')
writeFileSync(probeFile, 'command -v jq >/dev/null\n')

// The workflow runs on ubuntu-latest, so on a Linux runner these tests must run. Anywhere
// else they need a bash that reads host paths and has jq, which Git Bash on Windows is and
// the WSL launcher that a plain Windows PATH finds first is not.
const usable = spawnSync('bash', ['--noprofile', '--norc', probeFile]).status === 0
const required = process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux'
const skip = usable || required ? false : 'needs bash and jq on PATH'

function sweep(prs, { dryRun = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cruise-sweep-'))
  const put = (name, value) => writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value))
  put('list.json', prs.map(pr => ({ number: pr.number })))
  for (const pr of prs) {
    if (pr.unreadable) continue
    put(`pulls-${pr.number}.json`, pr.pull)
    put(`pulls-${pr.number}-commits.json`, pr.commits)
    put(`compare-main...${pr.pull.head.sha}.json`, { behind_by: pr.behind ?? 0 })
    if (pr.mergeRefused) put(`merge-${pr.number}.fail`, '')
    if (pr.mergesNow) put(`merge-${pr.number}.now`, '')
    if (pr.conflicts) put(`pulls-${pr.number}-update-branch.fail`, '')
  }
  // The token is a placeholder so that a real gh, were one found ahead of the stand-in, could
  // not act on the repository.
  const env = { ...process.env, GH_STUB_DIR: dir, GH_TOKEN: 'none', REPO, DRY_RUN: String(dryRun) }
  const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'
  env[key] = stubDir + delimiter + (env[key] ?? '')
  // A step that names no shell runs as `bash -e {0}`.
  const r = spawnSync('bash', ['-e', scriptFile], { encoding: 'utf8', env })
  const log = join(dir, 'calls.log')
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  return { status: r.status, out: r.stdout + r.stderr, calls, changes: calls.filter(c => c.startsWith('pr merge') || c.includes('-X PUT')) }
}

// The shape of a real Dependabot commit message, from a pull request of the sibling
// repository that shares this one's dependabot.yml.
function bump(updates, group) {
  const entries = updates.map(([name, type]) => [
    `- dependency-name: ${name}`,
    '  dependency-version: 1.2.3',
    '  dependency-type: direct:production',
    ...(type ? [`  update-type: version-update:semver-${type}`] : []),
    ...(group ? [`  dependency-group: ${group}`] : []),
  ].join('\n'))
  return [
    `ci: Bump ${updates[0][0]}`,
    '',
    `Bumps the ${group ?? 'x'} group with ${updates.length} update: [${updates[0][0]}](https://github.com/${updates[0][0]}).`,
    '',
    '',
    `Updates \`${updates[0][0]}\` from 1.2.2 to 1.2.3`,
    `- [Release notes](https://github.com/${updates[0][0]}/releases)`,
    '',
    '---',
    'updated-dependencies:',
    ...entries,
    '...',
    '',
    'Signed-off-by: dependabot[bot] <support@github.com>',
  ].join('\n')
}

const commit = (sha, parents, message, { author = 'dependabot[bot]', committer = 'web-flow', verified = true } = {}) => ({
  sha,
  parents: parents.map(p => ({ sha: p })),
  author: { login: author },
  committer: { login: committer },
  commit: { message, verification: { verified } },
})

function pr(number, { updates = [['anthropics/claude-code-action', 'patch']], group = 'actions-non-major', commits, pull = {}, ...rest } = {}) {
  const sha = `head${number}`
  commits ??= [commit(sha, ['base'], bump(updates, group))]
  return {
    number,
    commits,
    pull: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      user: { login: 'dependabot[bot]', type: 'Bot' },
      head: { sha: commits.at(-1).sha, repo: { full_name: REPO } },
      auto_merge: null,
      ...pull,
    },
    ...rest,
  }
}

const merge = n => `pr merge ${n} --repo ${REPO} --squash --auto --match-head-commit head${n}`
const update = n => `api -X PUT repos/${REPO}/pulls/${n}/update-branch -f expected_head_sha=head${n} --silent`

test('the sweep workflow has no pull request trigger and gives the job token nothing', () => {
  assert.doesNotMatch(workflow, /^\s*pull_request(_target)?:/m)
  assert.match(workflow, /^permissions: \{\}$/m)
  assert.match(workflow, /^ {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]$/m)
  assert.match(readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8'), /^name: CI\r?$/m)
  assert.match(workflow, /^ {2}push:\n {4}branches:\n {6}- main$/m)
  assert.match(workflow, /^ {2}schedule:\n {4}- cron: /m)
  assert.match(workflow, /^ {2}workflow_dispatch:\n {4}inputs:\n {6}dry_run:$/m)
  assert.equal(workflow.match(/secrets\.\w+/g).join(), 'secrets.PR_AUTOMATION_PAT')
})

test('sweep: nothing to do without an open Dependabot pull request', { skip }, () => {
  const r = sweep([])
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /No open Dependabot pull requests/)
  assert.deepEqual(r.changes, [])
})

test('sweep: a patch update gets auto-merge pinned to its head, and an update when it is behind main', { skip }, () => {
  const r = sweep([pr(7, { behind: 2 }), pr(8)])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge(7), update(7), merge(8)])
  assert.match(r.out, /Updated #7, which was 2 commit\(s\) behind main/)
  assert.match(r.out, /#8: up to date with main/)
})

test('sweep: a pull request that the merge call merges on the spot is reported as merged and left alone', { skip }, () => {
  const r = sweep([pr(7, { mergesNow: true }), pr(8, { behind: 1 })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge(7), merge(8), update(8)])
  assert.match(r.out, /Merged #7, which had nothing left to wait for/)
  assert.doesNotMatch(r.out, /Enabled squash auto-merge for #7|#7: up to date/)
  const compared = r.calls.findIndex(c => c.includes('/compare/main...head7'))
  assert.ok(compared !== -1 && compared < r.calls.indexOf(merge(7)), 'how far #7 is behind main is read before the merge call')
})

test('sweep: an npm group of minor and patch updates is eligible', { skip }, () => {
  const r = sweep([pr(7, { updates: [['typescript', 'minor'], ['@types/node', 'patch']], group: 'npm-non-major' })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge(7)])
})

test('sweep: a pull request that already carries a GitHub merge of main is still eligible', { skip }, () => {
  const commits = [
    commit('dep', ['base'], bump([['actions/checkout', 'minor']])),
    commit('head7', ['dep', 'main1'], "Merge branch 'main' into dependabot/x", { author: 'fantomc0der' }),
  ]
  const r = sweep([pr(7, { commits, behind: 1 })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge(7), update(7)])
})

test('sweep: auto-merge that is already on is left alone, and the branch is still updated', { skip }, () => {
  const on = { auto_merge: { merge_method: 'squash' } }
  const r = sweep([pr(7, { pull: on }), pr(8, { pull: on, behind: 1 })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [update(8)])
})

test('sweep: a major update, an update with no type, and a group with one untyped dependency are left for a person', { skip }, () => {
  const r = sweep([
    pr(1, { updates: [['actions/checkout', 'major']] }),
    pr(2, { updates: [['actions/checkout', 'patch'], ['actions/setup-node', 'major']] }),
    pr(3, { updates: [['actions/checkout', null]] }),
    pr(4, { updates: [['typescript', 'patch'], ['fsevents', null]], group: 'npm-non-major' }),
    pr(5, { commits: [commit('head5', ['base'], 'ci: Bump something by hand')] }),
  ])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2, 3, 4, 5]) assert.match(r.out, new RegExp(`#${n}: left for a person, it is not only patch and minor updates`))
})

test('sweep: a commit pushed from a clone or an unverified commit leaves the pull request for a person', { skip }, () => {
  const pushed = [
    commit('dep', ['base'], bump([['actions/checkout', 'patch']])),
    commit('head1', ['dep'], 'fix the lockfile', { author: 'fantomc0der', committer: 'fantomc0der' }),
  ]
  const localMerge = [
    commit('dep', ['base'], bump([['actions/checkout', 'patch']])),
    commit('head2', ['dep', 'main1'], "Merge branch 'main'", { author: 'fantomc0der', committer: 'fantomc0der' }),
  ]
  const unsigned = [commit('head3', ['base'], bump([['actions/checkout', 'patch']]), { verified: false })]
  const r = sweep([pr(1, { commits: pushed }), pr(2, { commits: localMerge }), pr(3, { commits: unsigned })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2, 3]) assert.match(r.out, new RegExp(`#${n}: left for a person, it carries commits`))
})

test('sweep: a pull request from a fork, a draft, a closed one, and one by someone else are skipped', { skip }, () => {
  const r = sweep([
    pr(1, { pull: { head: { sha: 'head1', repo: { full_name: 'someone/claude-plugin-cruise' } } } }),
    pr(2, { pull: { draft: true } }),
    pr(3, { pull: { state: 'closed' } }),
    pr(4, { pull: { user: { login: 'fantomc0der', type: 'User' } } }),
    pr(5, { pull: { base: { ref: 'release' } } }),
  ])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2, 3, 4, 5]) assert.match(r.out, new RegExp(`#${n}: skipped, not an open Dependabot pull request`))
})

test('sweep: a head that moved while it was being read is skipped', { skip }, () => {
  const stale = pr(1, { pull: { head: { sha: 'gone', repo: { full_name: REPO } } } })
  const overtaken = pr(2, {
    commits: [commit('dep', ['base'], bump([['actions/checkout', 'patch']])), commit('head2', ['dep', 'main1'], 'Merge', { author: 'fantomc0der' })],
    pull: { head: { sha: 'dep', repo: { full_name: REPO } } },
  })
  const r = sweep([stale, overtaken])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2]) assert.match(r.out, new RegExp(`#${n}: skipped, its head moved`))
})

test('sweep: a pull request that cannot be read, merged, or updated fails the run without stopping the others', { skip }, () => {
  const r = sweep([pr(1, { unreadable: true }), pr(2, { mergeRefused: true, behind: 1 }), pr(3, { conflicts: true, behind: 1 }), pr(4, { behind: 1 })])
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [merge(2), merge(3), update(3), merge(4), update(4)])
  for (const n of [1, 2, 3]) assert.match(r.out, new RegExp(`The sweep of #${n} failed`))
  assert.match(r.out, /Could not enable auto-merge for #2/)
  assert.match(r.out, /Could not update #3 with main/)
  assert.doesNotMatch(r.out, /The sweep of #4 failed/)
})

test('sweep: a dry run reports what it would do and changes nothing', { skip }, () => {
  const r = sweep([pr(7, { behind: 2 })], { dryRun: true })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  assert.match(r.out, new RegExp(`dry run: gh ${merge(7).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  assert.match(r.out, /Dry run, nothing changed: Updated #7/)
})
