import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REPO, daysAgo, envValue, runStep, skip, stepScript, workflowText } from './workflow-steps.mjs'

// The two steps of dependabot-fix.yml that decide things without the model: whether a
// maintenance run starts, and whether the pull request it opened is armed to merge.

const workflow = workflowText('dependabot-fix.yml')
const statusScript = stepScript(workflow, 'Check open alerts and pull requests already in flight')
const armScript = stepScript(workflow, 'Require and arm the maintenance pull request')
const PREFIX = envValue(workflow, 'MAINTENANCE_PREFIX')
const STEP_ENV = {
  MAINTENANCE_PREFIX: PREFIX,
  LANDING_WITHIN_DAYS: envValue(workflow, 'LANDING_WITHIN_DAYS'),
  STALE_AFTER_DAYS: envValue(workflow, 'STALE_AFTER_DAYS'),
}

const alert = number => ({ number, state: 'open' })
const alerts = count => Array.from({ length: count }, (_, i) => alert(i + 1))
// A Dependabot pull request as `gh pr list --json` gives it.
const dependabot = (number, { days = 1, armed = true } = {}) => ({
  number,
  title: `deps: bump something (#${number})`,
  createdAt: daysAgo(days),
  autoMergeRequest: armed ? { mergeMethod: 'SQUASH' } : null,
})
// An open pull request as the REST list gives it.
const open = (number, { days = 0, ref = `${PREFIX}${number}`, repo = REPO } = {}) => ({
  number,
  created_at: daysAgo(days),
  head: { ref, repo: { full_name: repo } },
})

// `pages` is the open alerts as the API pages them, or null for a call that fails.
function status({ pages = [[]], dependabotPrs = [], pulls = [] } = {}) {
  const files = { 'list.json': dependabotPrs, 'pulls.json': pulls }
  if (pages === null) files['dependabot-alerts.fail'] = ''
  else pages.forEach((page, i) => (files[`dependabot-alerts.${i + 1}.json`] = page))
  return runStep(statusScript, { files, env: STEP_ENV })
}

test('the maintenance workflow runs weekly or by hand, with a job token that only reads', () => {
  const sweep = workflowText('dependabot-auto-merge.yml')
  assert.match(workflow, /^on:\n {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \d"\n {2}workflow_dispatch:\n$/m)
  assert.notEqual(workflow.match(/cron: "(\d+ \d+)/)[1], sweep.match(/cron: "(\d+ \d+)/)[1], 'not in the same slot as the sweep')
  assert.match(workflow, /^ {4}permissions:\n {6}contents: read\n {4}env:$/m)
  assert.deepEqual([...new Set(workflow.match(/secrets\.\w+/g))].sort(), ['secrets.ANTHROPIC_API_KEY', 'secrets.PR_AUTOMATION_PAT'])
})

test('the two workflows agree on the branch prefix of a maintenance pull request', () => {
  assert.equal(envValue(workflowText('dependabot-auto-merge.yml'), 'MAINTENANCE_PREFIX'), PREFIX)
})

test('the maintenance workflow pins the action and Claude Code as the other workflows do', () => {
  const pin = text => text.match(/uses: (anthropics\/claude-code-action@\S+)/)[1]
  assert.equal(pin(workflow), pin(workflowText('claude-review.yml')))
  assert.equal(workflow.match(/@anthropic-ai\/claude-code@(\S+)/)[1], envValue(workflowText('ci.yml'), 'CLAUDE_CODE_VERSION'))
})

test('status: no open alert starts nothing', { skip }, () => {
  const r = status()
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '0', should_run: 'false' })
  assert.match(r.out, /Open alerts: 0; .*Nothing to start/s)
  assert.deepEqual(r.changes, [])
})

test('status: open alerts with nothing in flight start a run', { skip }, () => {
  const r = status({ pages: [alerts(3)] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '3', should_run: 'true' })
  assert.match(r.calls[0], /^api --paginate repos\/\S+\/dependabot\/alerts\?state=open&per_page=100 --jq length$/)
})

test('status: the alerts of every page are counted', { skip }, () => {
  const r = status({ pages: [alerts(100), alerts(5)] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '105', should_run: 'true' })
})

test('status: an alerts call that fails ends the step red and starts nothing', { skip }, () => {
  const r = status({ pages: null })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /::error::Could not read the Dependabot alerts of /)
  assert.deepEqual(r.outputs, {})
})

test('status: a Dependabot pull request that is armed and new holds the run back, one that waits for a person does not', { skip }, () => {
  const landing = status({ pages: [alerts(2)], dependabotPrs: [dependabot(14, { days: 2 }), dependabot(9, { days: 40, armed: false })] })
  assert.equal(landing.status, 0, landing.out)
  assert.deepEqual(landing.outputs, { alert_count: '2', should_run: 'false' })
  assert.match(landing.out, /about to land: 1; other open Dependabot pull requests: 1;/)

  const waiting = status({ pages: [alerts(2)], dependabotPrs: [dependabot(14, { days: 2, armed: false }), dependabot(9, { days: 8 })] })
  assert.equal(waiting.status, 0, waiting.out)
  assert.deepEqual(waiting.outputs, { alert_count: '2', should_run: 'true' })
  assert.match(waiting.out, /about to land: 0; other open Dependabot pull requests: 2;/)
})

test('status: a maintenance pull request from the last days holds the run back without failing it', { skip }, () => {
  const r = status({ pages: [alerts(2)], pulls: [open(21, { days: 1 })] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '2', should_run: 'false' })
  assert.match(r.out, /open maintenance pull requests: 1\./)
})

test('status: a maintenance pull request is known by its branch in this repository, not by its title', { skip }, () => {
  const r = status({ pages: [alerts(2)], pulls: [open(21, { days: 9, repo: 'someone/claude-plugin-cruise' }), open(22, { days: 9, ref: 'docs/dependency-maintenance' })] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '2', should_run: 'true' })
})

test('status: a maintenance pull request left open past the limit fails the run', { skip }, () => {
  const r = status({ pages: [alerts(2)], pulls: [open(21, { days: 3 }), open(22, { days: 1 })] })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /::error::Maintenance pull request #21, opened \S+, has been open for more than 2 days/)
  assert.doesNotMatch(r.out, /::error::Maintenance pull request #22/)
  assert.equal(r.outputs.should_run, undefined)

  const quiet = status({ pulls: [open(21, { days: 3 })] })
  assert.equal(quiet.status, 1, 'also when no alert is open')
})

// `opened` is the pull request Claude opened from the branch, as `gh pr view --json` gives it.
function arm({ opened, dependabotPrs = [], mergeRefused = false } = {}) {
  const files = { 'list-head.json': opened ? [{ number: opened.number }] : [], 'list.json': dependabotPrs }
  if (opened) files[`view-${opened.number}.json`] = { headRefOid: 'abc123', labels: (opened.labels ?? []).map(name => ({ name })), files: opened.files.map(path => ({ path })) }
  if (mergeRefused) files[`merge-${opened.number}.fail`] = ''
  return runStep(armScript, { files, env: { BRANCH: `${PREFIX}777`, ALERTS: '2' } })
}

const armed = `pr merge 21 --repo ${REPO} --squash --auto --match-head-commit abc123`

test('last step: no pull request from the branch fails the run and lists what Dependabot has open', { skip }, () => {
  const r = arm({ dependabotPrs: [dependabot(9, { days: 40, armed: false })] })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /#9 \(open since \d{4}-\d\d-\d\d\): deps: bump something/)
  assert.match(r.out, /::error::No maintenance pull request was opened from \S+777 and 2 alert\(s\) are still open/)
  assert.deepEqual(r.changes, [])
  assert.match(r.calls[0], new RegExp(`^pr list .*--head ${PREFIX}777 `))
})

test('last step: a pull request that changes only manifests and workflow pins is armed at the head that was checked', { skip }, () => {
  const r = arm({ opened: { number: 21, files: ['package.json', 'package-lock.json', '.github/workflows/ci.yml'] } })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [armed])
})

test('last step: a pull request that reaches past a dependency fix is not armed', { skip }, () => {
  for (const path of ['src/run.mjs', 'tests/unit/cli.test.mjs', 'scripts/check-release.mjs', 'changelog/unreleased.md', '.github/dependabot.yml', '.github/workflows/nested/ci.yml', 'bench/package.json']) {
    const r = arm({ opened: { number: 21, files: ['package-lock.json', path] } })
    assert.equal(r.status, 1, r.out)
    assert.match(r.out, new RegExp(`^  ${path.replace(/[.]/g, '\\.')}$`, 'm'))
    assert.match(r.out, /::error::Maintenance pull request #21 changes more than a dependency fix does/)
    assert.deepEqual(r.changes, [])
  }
})

test('last step: the label that waives the changelog gate keeps a pull request from being armed', { skip }, () => {
  const r = arm({ opened: { number: 21, files: ['package-lock.json'], labels: ['dependencies', 'skip-changelog'] } })
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [])
})

test('last step: a merge call that is refused fails the run', { skip }, () => {
  const r = arm({ opened: { number: 21, files: ['package-lock.json'] }, mergeRefused: true })
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [armed])
  assert.doesNotMatch(r.out, /merges once the checks/)
})
