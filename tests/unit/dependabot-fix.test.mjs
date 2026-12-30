import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { FORK, REPO, daysAgo, envValue, root, runStep, skip, stepScript, workflowText } from './workflow-steps.mjs'

// The two steps of dependabot-fix.yml that decide things without the model: whether a
// maintenance run starts and what Claude is handed when it does, and whether the pull request
// it opened is set to merge.

// The one value here that belongs to this repository: the instructions file its prompt reads.
const INSTRUCTIONS = 'AGENTS.md'

const workflow = workflowText('dependabot-fix.yml')
const statusScript = stepScript(workflow, 'Check open alerts and pull requests already in flight')
const mergeScript = stepScript(workflow, 'Require the maintenance pull request and set it to merge')
const PREFIX = envValue(workflow, 'MAINTENANCE_PREFIX')
const ALERTS_FILE = envValue(workflow, 'ALERTS_FILE')
const BODY_FILE = envValue(workflow, 'BODY_FILE')
const STEP_ENV = {
  MAINTENANCE_PREFIX: PREFIX,
  ALERTS_FILE,
  LANDING_WITHIN_DAYS: envValue(workflow, 'LANDING_WITHIN_DAYS'),
  STALE_AFTER_DAYS: envValue(workflow, 'STALE_AFTER_DAYS'),
}

// An open alert as the API gives it, cut down to what is read plus some of what is not.
const alert = number => ({
  number,
  state: 'open',
  dependency: { package: { ecosystem: 'npm', name: `package-${number}` }, manifest_path: 'package-lock.json', scope: 'development', relationship: 'transitive' },
  security_advisory: {
    ghsa_id: `GHSA-${number}`,
    cve_id: null,
    summary: `Something wrong in package-${number}`,
    description: 'A long description.\n'.repeat(200),
    severity: 'high',
    references: [{ url: 'https://example.com/advisory' }],
  },
  security_vulnerability: { vulnerable_version_range: '< 1.2.3', first_patched_version: { identifier: '1.2.3' } },
  url: `https://api.github.com/repos/${REPO}/dependabot/alerts/${number}`,
  html_url: `https://github.com/${REPO}/security/dependabot/${number}`,
  created_at: '2026-01-02T03:04:05Z',
  updated_at: '2026-01-03T03:04:05Z',
  dismissed_at: null,
})
const alerts = (count, from = 1) => Array.from({ length: count }, (_, i) => alert(from + i))
// What the status step leaves of an alert for Claude.
const handedOver = number => ({
  number,
  severity: 'high',
  ecosystem: 'npm',
  package: `package-${number}`,
  manifest_path: 'package-lock.json',
  scope: 'development',
  relationship: 'transitive',
  vulnerable_version_range: '< 1.2.3',
  first_patched_version: '1.2.3',
  ghsa_id: `GHSA-${number}`,
  cve_id: null,
  summary: `Something wrong in package-${number}`,
  html_url: `https://github.com/${REPO}/security/dependabot/${number}`,
  created_at: '2026-01-02T03:04:05Z',
})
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
  const r = runStep(statusScript, { files, env: STEP_ENV })
  const file = join(r.workspace, ALERTS_FILE)
  return { ...r, written: readdirSync(r.workspace), alertsFile: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined }
}

test('the maintenance workflow runs weekly or by hand, with a job token that only reads', () => {
  const sweep = workflowText('dependabot-auto-merge.yml')
  assert.match(workflow, /^on:\n {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \d"\n {2}workflow_dispatch:\n$/m)
  assert.notEqual(workflow.match(/cron: "(\d+ \d+)/)[1], sweep.match(/cron: "(\d+ \d+)/)[1], 'not in the same slot as the sweep')
  assert.match(workflow, /^ {4}permissions:\n {6}contents: read\n {4}env:$/m)
  assert.deepEqual([...new Set(workflow.match(/secrets\.\w+/g))].sort(), ['secrets.CLAUDE_CODE_OAUTH_TOKEN', 'secrets.PR_AUTOMATION_PAT'])
})

test('the two workflows agree on the branch prefix of a maintenance pull request', () => {
  assert.equal(envValue(workflowText('dependabot-auto-merge.yml'), 'MAINTENANCE_PREFIX'), PREFIX)
})

test('the maintenance workflow pins the action and Claude Code as the other workflows do', () => {
  const pin = text => text.match(/uses: (anthropics\/claude-code-action@\S+)/)[1]
  assert.equal(pin(workflow), pin(workflowText('claude-review.yml')))
  assert.equal(envValue(workflow, 'CLAUDE_CODE_VERSION'), envValue(workflowText('ci.yml'), 'CLAUDE_CODE_VERSION'))
  assert.match(workflow, /npm install -g @anthropic-ai\/claude-code@\$\{\{ env\.CLAUDE_CODE_VERSION \}\}$/m)
})

test('Claude is limited to named commands, without `gh api`, and is handed the alerts as a file', () => {
  const allowed = workflow.match(/^ +--allowedTools "(.+)"$/m)[1].split(/,(?![^(]*\))/)
  assert.match(workflow, /^ +--permission-mode acceptEdits$/m)
  for (const rule of allowed) assert.match(rule, /^(Read|Glob|Grep|Bash\((gh pr|gh release|git|npm|node|claude plugin) ?[^()]*\))$/, rule)
  assert.ok(!allowed.some(rule => /gh api|gh pr (merge|edit|close|comment|review)|gh workflow|npm run (release|bench)/.test(rule)))
  assert.deepEqual(allowed.filter(rule => rule.includes('git push')), ['Bash(git push origin ${{ env.BRANCH }})'])

  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts
  const named = [...workflow.matchAll(/Bash\(npm run ([\w:-]+):\*\)/g)].map(m => m[1])
  assert.ok(named.length > 0)
  for (const name of named) assert.ok(name in scripts, `package.json has the script ${name}`)

  assert.ok(workflow.includes(`Read ${INSTRUCTIONS} first.`))
  assert.ok(existsSync(join(root, INSTRUCTIONS)), `${INSTRUCTIONS} exists`)
  assert.ok(workflow.includes('The open alerts are in `${{ env.ALERTS_FILE }}`'))
  assert.ok(workflow.includes('--body-file ${{ env.BODY_FILE }}`'))
  assert.notEqual(ALERTS_FILE, BODY_FILE)
  assert.ok(workflow.includes(`printf '%s\\n' "$ALERTS_FILE" "$BODY_FILE" >> .git/info/exclude`), 'both scratch files are kept out of commits')
})

test('status: no open alert starts nothing and writes nothing', { skip }, () => {
  const r = status()
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '0', should_run: 'false' })
  assert.match(r.out, /Open alerts: 0; .*Nothing to start/s)
  assert.deepEqual(r.changes, [])
  assert.deepEqual(r.written, [])
})

test('status: open alerts with nothing in flight start a run, and one read of the alerts feeds the count and the file', { skip }, () => {
  const r = status({ pages: [alerts(3)] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '3', should_run: 'true' })
  assert.deepEqual(r.calls.filter(c => c.includes('/dependabot/alerts')), [`api --paginate repos/${REPO}/dependabot/alerts?state=open&per_page=100`])
  assert.deepEqual(r.written, [ALERTS_FILE])
})

test('status: the alerts file holds the fields a fix needs and not the rest of the advisory', { skip }, () => {
  const r = status({ pages: [alerts(2)] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.alertsFile, [handedOver(1), handedOver(2)])
})

test('status: the alerts of every page are counted and written', { skip }, () => {
  const r = status({ pages: [alerts(100), alerts(5, 101)] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '105', should_run: 'true' })
  assert.deepEqual(r.alertsFile.map(a => a.number), Array.from({ length: 105 }, (_, i) => i + 1))
})

test('status: an alerts call that fails ends the step red and starts nothing', { skip }, () => {
  const r = status({ pages: null })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /::error::Could not read the open Dependabot alerts of /)
  assert.deepEqual(r.outputs, {})
  assert.deepEqual(r.written, [])
})

test('status: a Dependabot pull request that is armed and new holds the run back, one that waits for a person does not', { skip }, () => {
  const landing = status({ pages: [alerts(2)], dependabotPrs: [dependabot(14, { days: 2 }), dependabot(9, { days: 40, armed: false })] })
  assert.equal(landing.status, 0, landing.out)
  assert.deepEqual(landing.outputs, { alert_count: '2', should_run: 'false' })
  assert.match(landing.out, /about to land: 1; other open Dependabot pull requests: 1;/)
  assert.deepEqual(landing.written, [])

  const waiting = status({ pages: [alerts(2)], dependabotPrs: [dependabot(14, { days: 2, armed: false }), dependabot(9, { days: 8 })] })
  assert.equal(waiting.status, 0, waiting.out)
  assert.deepEqual(waiting.outputs, { alert_count: '2', should_run: 'true' })
  assert.match(waiting.out, /about to land: 0; other open Dependabot pull requests: 2;/)
  assert.deepEqual(waiting.written, [ALERTS_FILE])
})

test('status: a maintenance pull request from the last days holds the run back without failing it', { skip }, () => {
  const r = status({ pages: [alerts(2)], pulls: [open(21, { days: 1 })] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '2', should_run: 'false' })
  assert.match(r.out, /open maintenance pull requests: 1\./)
  assert.deepEqual(r.written, [])
})

test('status: a maintenance pull request is known by its branch in this repository, not by its title', { skip }, () => {
  const r = status({ pages: [alerts(2)], pulls: [open(21, { days: 9, repo: FORK }), open(22, { days: 9, ref: 'docs/dependency-maintenance' })] })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.outputs, { alert_count: '2', should_run: 'true' })
})

test('status: a maintenance pull request left open past the limit fails the run', { skip }, () => {
  const r = status({ pages: [alerts(2)], pulls: [open(21, { days: 3 }), open(22, { days: 1 })] })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /::error::Maintenance pull request #21, opened \S+, has been open for more than 2 days/)
  assert.doesNotMatch(r.out, /::error::Maintenance pull request #22/)
  assert.equal(r.outputs.should_run, undefined)
  assert.deepEqual(r.written, [])

  const quiet = status({ pulls: [open(21, { days: 3 })] })
  assert.equal(quiet.status, 1, 'also when no alert is open')
})

// `opened` is the pull request Claude opened from the branch. `files` is its changed files, or
// an array of arrays for a list that comes in pages.
function setToMerge({ opened, dependabotPrs = [], mergeRefused = false } = {}) {
  const files = { 'list-head.json': opened ? [{ number: opened.number }] : [], 'list.json': dependabotPrs }
  if (opened) {
    files[`pulls-${opened.number}.json`] = { number: opened.number, head: { sha: 'abc123' }, labels: (opened.labels ?? []).map(name => ({ name })) }
    const pages = Array.isArray(opened.files[0]) ? opened.files : [opened.files]
    pages.forEach((page, i) => (files[`pulls-${opened.number}-files.${i + 1}.json`] = page.map(filename => ({ filename }))))
  }
  if (mergeRefused) files[`merge-${opened.number}.fail`] = ''
  return runStep(mergeScript, { files, env: { BRANCH: `${PREFIX}777`, ALERTS: '2' } })
}

const merge = `pr merge 21 --repo ${REPO} --squash --auto --match-head-commit abc123`

test('last step: no pull request from the branch fails the run and lists what Dependabot has open', { skip }, () => {
  const r = setToMerge({ dependabotPrs: [dependabot(9, { days: 40, armed: false })] })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /#9 \(open since \d{4}-\d\d-\d\d\): deps: bump something/)
  assert.match(r.out, /::error::No maintenance pull request was opened from \S+777 and 2 alert\(s\) are still open/)
  assert.deepEqual(r.changes, [])
  assert.match(r.calls[0], new RegExp(`^pr list .*--head ${PREFIX}777 `))
})

test('last step: a pull request that changes only manifests and workflow pins is set to merge at the head read before its files', { skip }, () => {
  const r = setToMerge({ opened: { number: 21, files: ['package.json', 'package-lock.json', '.github/workflows/ci.yml'] } })
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(r.changes, [merge])
  assert.match(r.out, /Enabled squash auto-merge for #21\./)
  const head = r.calls.indexOf(`api repos/${REPO}/pulls/21`)
  const files = r.calls.findIndex(c => c.includes('/pulls/21/files'))
  assert.ok(head !== -1 && head < files, 'the head is read before the files')
})

test('last step: a pull request that changes any other file is not set to merge', { skip }, () => {
  for (const path of ['src/index.mjs', 'tests/unit/some.test.mjs', 'scripts/check-release.mjs', 'changelog/unreleased.md', '.github/dependabot.yml', '.github/workflows/nested/ci.yml', 'nested/package.json']) {
    const r = setToMerge({ opened: { number: 21, files: ['package-lock.json', path] } })
    assert.equal(r.status, 1, r.out)
    assert.match(r.out, new RegExp(`^${path.replace(/[.]/g, '\\.')}$`, 'm'))
    assert.match(r.out, /::error::Maintenance pull request #21 changes the files listed in this step's log/)
    assert.deepEqual(r.changes, [])
  }
})

test('last step: a file on a later page of the changed files counts too', { skip }, () => {
  const r = setToMerge({ opened: { number: 21, files: [['package.json', 'package-lock.json'], ['src/index.mjs']] } })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /^src\/index\.mjs$/m)
  assert.deepEqual(r.changes, [])
})

test('last step: a changed-file list that comes back empty is not taken for a dependency fix', { skip }, () => {
  const r = setToMerge({ opened: { number: 21, files: [] } })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /^\(no changed files were listed\)$/m)
  assert.match(r.out, /::error::Maintenance pull request #21 /)
  assert.deepEqual(r.changes, [])
})

test('last step: the label that waives the changelog gate keeps a pull request from being set to merge', { skip }, () => {
  const r = setToMerge({ opened: { number: 21, files: ['package-lock.json'], labels: ['dependencies', 'skip-changelog'] } })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /::error::Maintenance pull request #21 carries the skip-changelog label/)
  assert.deepEqual(r.changes, [])

  const other = setToMerge({ opened: { number: 21, files: ['package-lock.json'], labels: ['dependencies'] } })
  assert.equal(other.status, 0, other.out)
  assert.deepEqual(other.changes, [merge])
})

test('last step: a merge call that is refused fails the run', { skip }, () => {
  const r = setToMerge({ opened: { number: 21, files: ['package-lock.json'] }, mergeRefused: true })
  assert.equal(r.status, 1, r.out)
  assert.deepEqual(r.changes, [merge])
  assert.doesNotMatch(r.out, /Enabled squash auto-merge/)
})
