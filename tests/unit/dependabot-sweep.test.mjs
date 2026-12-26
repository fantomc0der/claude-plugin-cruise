import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FORK, OWNER, REPO, envValue, runStep, skip, stepScript, workflowText } from './workflow-steps.mjs'

// The sweep script of dependabot-auto-merge.yml against canned API responses.

const workflow = workflowText('dependabot-auto-merge.yml')
const script = stepScript(workflow)
const PREFIX = envValue(workflow, 'MAINTENANCE_PREFIX')
// The account PR_AUTOMATION_PAT belongs to, which opens the maintenance pull request.
const ME = 'maintainer'

// `prs` are the pull requests Dependabot opened and `maintenance` every other open one. `me`
// is what `gh api user` answers, or null for a token that cannot say.
function sweep(prs, { dryRun = false, maintenance = [], me = ME } = {}) {
  const files = { 'list.json': prs.map(pr => ({ number: pr.number })) }
  const all = [...prs, ...maintenance]
  files['pulls.json'] = all.map(pr => ({ number: pr.number, head: { ref: pr.pull.head.ref } }))
  if (me !== null) files['user.json'] = { login: me }
  for (const pr of all) {
    if (pr.unreadable) continue
    files[`pulls-${pr.number}.json`] = pr.pull
    if (pr.commits) files[`pulls-${pr.number}-commits.json`] = pr.commits
    files[`compare-main...${pr.pull.head.sha}.json`] = { behind_by: pr.behind ?? 0 }
    if (pr.mergeRefused) files[`merge-${pr.number}.fail`] = ''
    if (pr.mergesNow) files[`merge-${pr.number}.now`] = ''
    if (pr.updateRefused || pr.lands) files[`pulls-${pr.number}-update-branch.fail`] = ''
    if (pr.lands) files[`pulls-${pr.number}-update-branch.lands`] = ''
  }
  return runStep(script, { files, env: { DRY_RUN: String(dryRun), MAINTENANCE_PREFIX: PREFIX } })
}

// The shape of a real Dependabot commit message for a grouped update.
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
      head: { ref: `dependabot/npm_and_yarn/x-${number}`, sha: commits.at(-1).sha, repo: { full_name: REPO } },
      auto_merge: null,
      mergeable: true,
      ...pull,
    },
    ...rest,
  }
}

// The pull request the Dependency Maintenance workflow opens and arms.
function upkeep(number, { pull = {}, head = {}, ...rest } = {}) {
  return {
    number,
    pull: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      user: { login: ME, type: 'User' },
      head: { ref: `${PREFIX}${number}`, sha: `head${number}`, repo: { full_name: REPO }, ...head },
      auto_merge: { merge_method: 'squash' },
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
  assert.match(workflow, /^ {2}workflow_run:\n(?: {4}#.*\n)* {4}workflows: \[CI\]\n {4}types: \[completed\]$/m)
  assert.match(workflowText('ci.yml'), /^name: CI$/m)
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
  assert.match(r.out, /Merged #7, which already met every requirement of main/)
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
    commit('head7', ['dep', 'main1'], "Merge branch 'main' into dependabot/x", { author: OWNER }),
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
    commit('head1', ['dep'], 'fix the lockfile', { author: OWNER, committer: OWNER }),
  ]
  const localMerge = [
    commit('dep', ['base'], bump([['actions/checkout', 'patch']])),
    commit('head2', ['dep', 'main1'], "Merge branch 'main'", { author: OWNER, committer: OWNER }),
  ]
  const unsigned = [commit('head3', ['base'], bump([['actions/checkout', 'patch']]), { verified: false })]
  const r = sweep([pr(1, { commits: pushed }), pr(2, { commits: localMerge }), pr(3, { commits: unsigned })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2, 3]) assert.match(r.out, new RegExp(`#${n}: left for a person, it carries commits`))
})

test('sweep: a pull request from a fork, a draft, a closed one, and one by someone else are skipped', { skip }, () => {
  const r = sweep([
    pr(1, { pull: { head: { ref: 'dependabot/x', sha: 'head1', repo: { full_name: FORK } } } }),
    pr(2, { pull: { draft: true } }),
    pr(3, { pull: { state: 'closed' } }),
    pr(4, { pull: { user: { login: OWNER, type: 'User' } } }),
    pr(5, { pull: { base: { ref: 'release' } } }),
  ])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2, 3, 4, 5]) assert.match(r.out, new RegExp(`#${n}: skipped, not an open Dependabot pull request`))
})

test('sweep: a head that moved while it was being read is skipped', { skip }, () => {
  const stale = pr(1, { pull: { head: { ref: 'dependabot/x', sha: 'gone', repo: { full_name: REPO } } } })
  const overtaken = pr(2, {
    commits: [commit('dep', ['base'], bump([['actions/checkout', 'patch']])), commit('head2', ['dep', 'main1'], 'Merge', { author: OWNER })],
    pull: { head: { ref: 'dependabot/x', sha: 'dep', repo: { full_name: REPO } } },
  })
  const r = sweep([stale, overtaken])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [1, 2]) assert.match(r.out, new RegExp(`#${n}: skipped, its head moved`))
})

test('sweep: a pull request that cannot be read, merged, or updated fails the run without stopping the others', { skip }, () => {
  const r = sweep([pr(1, { unreadable: true }), pr(2, { mergeRefused: true, behind: 1 }), pr(3, { updateRefused: true, behind: 1 }), pr(4, { behind: 1 })])
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [merge(2), merge(3), update(3), merge(4), update(4)])
  for (const n of [1, 2, 3]) assert.match(r.out, new RegExp(`The sweep of #${n} failed`))
  assert.match(r.out, /Could not enable auto-merge for #2/)
  assert.match(r.out, /Could not update #3 with main/)
  assert.doesNotMatch(r.out, /The sweep of #4 failed/)
})

test('sweep: a conflicting pull request is left to Dependabot while the branch is only its commits', { skip }, () => {
  const r = sweep([pr(7, { behind: 1, pull: { mergeable: false } }), pr(8, { behind: 1 })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge(8), update(8)])
  assert.match(r.out, /#7: conflicts with main, waiting for Dependabot to rebase it/)
  assert.doesNotMatch(r.out, /::error::/)
})

test('sweep: a conflicting pull request that carries a merge of main fails the run and asks for a recreate', { skip }, () => {
  const commits = n => [
    commit('dep', ['base'], bump([['actions/checkout', 'minor']])),
    commit(`head${n}`, ['dep', 'main1'], "Merge branch 'main' into dependabot/x", { author: OWNER }),
  ]
  const on = { auto_merge: { merge_method: 'squash' } }
  const r = sweep([
    pr(7, { commits: commits(7), behind: 1, pull: { mergeable: false } }),
    pr(8, { commits: commits(8), behind: 1, pull: { mergeable: false, ...on } }),
    pr(9, { behind: 1 }),
  ])
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [merge(9), update(9)])
  for (const n of [7, 8]) {
    assert.match(r.out, new RegExp(`::error::#${n} conflicts with main and Dependabot no longer rebases it\\. Comment \`@dependabot recreate\` on it`))
    assert.match(r.out, new RegExp(`The sweep of #${n} failed`))
  }
})

test('sweep: only a conflict GitHub has confirmed counts, and only on a pull request the sweep would act on', { skip }, () => {
  const major = [
    commit('dep', ['base'], bump([['actions/checkout', 'major']])),
    commit('head2', ['dep', 'main1'], "Merge branch 'main' into dependabot/x", { author: OWNER }),
  ]
  const r = sweep([pr(1, { pull: { mergeable: null } }), pr(2, { commits: major, pull: { mergeable: false } })])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge(1)])
  assert.match(r.out, /#2: left for a person, it is not only patch and minor updates/)
})

test('sweep: a dry run reports what it would do and changes nothing', { skip }, () => {
  const r = sweep([pr(7, { behind: 2 })], { dryRun: true })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  assert.match(r.out, new RegExp(`dry run: gh ${merge(7).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  assert.match(r.out, /Dry run, nothing changed: Updated #7/)
})

test('sweep: an armed maintenance pull request is updated when it is behind main, and never armed or merged', { skip }, () => {
  const r = sweep([], { maintenance: [upkeep(21, { behind: 3 }), upkeep(22)] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [update(21)])
  assert.match(r.out, /No open Dependabot pull requests/)
  assert.match(r.out, /Updated #21, which was 3 commit\(s\) behind main/)
  assert.match(r.out, /#22: up to date with main/)
})

test('sweep: a maintenance pull request without auto-merge is left as its owner left it', { skip }, () => {
  const r = sweep([], { maintenance: [upkeep(21, { behind: 3, pull: { auto_merge: null } })] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  assert.match(r.out, /#21: left for a person, auto-merge is not enabled/)
})

test('sweep: only a pull request the token\'s account opened from this repository on the prefix branch counts as maintenance', { skip }, () => {
  const r = sweep([], {
    maintenance: [
      upkeep(21, { behind: 1, head: { repo: { full_name: FORK } } }),
      upkeep(22, { behind: 1, pull: { user: { login: 'someone', type: 'User' } } }),
      upkeep(23, { behind: 1, head: { ref: 'ci/dependency-maintenance' } }),
      upkeep(24, { behind: 1, pull: { draft: true } }),
      upkeep(25, { behind: 1, pull: { base: { ref: 'release' } } }),
      upkeep(26, { behind: 1, pull: { state: 'closed' } }),
    ],
  })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  for (const n of [21, 22, 24, 25, 26]) assert.match(r.out, new RegExp(`#${n}: skipped, not an open maintenance pull request that ${ME} opened`))
  assert.doesNotMatch(r.out, /#23/)
  assert.ok(!r.calls.some(c => c.includes('/pulls/23')), 'a branch without the prefix is not read at all')
})

test('sweep: a maintenance pull request that merges between the read and the update is not an error', { skip }, () => {
  const r = sweep([], { maintenance: [upkeep(21, { behind: 1, lands: true }), upkeep(22, { behind: 1 })] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [update(21), update(22)])
  assert.match(r.out, /#21: merged or closed while it was being swept/)
  assert.doesNotMatch(r.out, /::error::/)
})

test('sweep: a maintenance pull request that cannot be updated fails the run, and the others are still swept', { skip }, () => {
  const r = sweep([pr(7)], { maintenance: [upkeep(21, { behind: 1, updateRefused: true }), upkeep(22, { behind: 1 })] })
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [merge(7), update(21), update(22)])
  assert.match(r.out, /Could not update #21 with main\. It may conflict; closing it lets the next Dependency Maintenance run rebuild it/)
  assert.match(r.out, /The sweep of #21 failed/)
})

test('sweep: a token that cannot name its account fails the run after the Dependabot pull requests were swept', { skip }, () => {
  const r = sweep([pr(7)], { maintenance: [upkeep(21, { behind: 1 })], me: null })
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [merge(7)])
  assert.match(r.out, /Could not read which account PR_AUTOMATION_PAT belongs to/)
})

test('sweep: a dry run updates no maintenance pull request', { skip }, () => {
  const r = sweep([], { maintenance: [upkeep(21, { behind: 2 })], dryRun: true })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [])
  assert.match(r.out, /Dry run, nothing changed: Updated #21, which was 2 commit\(s\) behind main/)
})
