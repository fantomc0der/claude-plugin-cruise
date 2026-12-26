import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Runs a `run:` step of a workflow, taken from the workflow file as the runner would run it,
// against canned API responses. `gh` is a stand-in that serves the files a scenario wrote and
// logs every call, so a test can say exactly what a step read and what it changed.

// The one value here that belongs to this repository.
export const REPO = 'fantomc0der/claude-plugin-cruise'

export const OWNER = REPO.split('/')[0]
// The same repository name under another account, as a fork has it.
export const FORK = `someone/${REPO.split('/')[1]}`

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

export const workflowText = file => readFileSync(join(root, '.github', 'workflows', file), 'utf8').replace(/\r\n/g, '\n')

// The value a workflow gives an `env:` key, as the runner would pass it to a step.
export function envValue(text, key) {
  const found = text.match(new RegExp(`^\\s*${key}: (\\S+)$`, 'm'))
  assert.ok(found, `the workflow sets ${key}`)
  return found[1]
}

// The script of the step with this name, or of the only step that has one.
export function stepScript(text, name) {
  const lines = text.split('\n')
  const isRun = l => /^\s*run: \|\s*$/.test(l)
  const from = name === undefined ? 0 : lines.findIndex(l => l.trim() === `- name: ${name}`)
  assert.notEqual(from, -1, `the workflow has a step named ${name}`)
  const at = lines.findIndex((l, i) => i > from && isRun(l))
  assert.notEqual(at, -1, 'the step has a run block')
  if (name === undefined) assert.equal(lines.filter(isRun).length, 1, 'the workflow has one run block')
  else assert.ok(!lines.slice(from + 1, at).some(l => /^\s*- /.test(l)), 'the run block belongs to that step')
  const indent = lines[at].search(/\S/) + 2
  const body = []
  for (const l of lines.slice(at + 1)) {
    if (l.trim() !== '' && l.search(/\S/) < indent) break
    body.push(l.slice(indent))
  }
  return body.join('\n')
}

// A scenario is a directory of files named after the call that reads them: `list` for
// `gh pr list`, `list-head` for one with --head, `user`, and for `gh api` the path under the
// repository with its slashes as dashes and no query. `<name>.1.json`, `<name>.2.json` are the
// pages of a paginated call, and `<name>.fail` makes the call fail.
const GH = `#!/usr/bin/env bash
set -euo pipefail
dir=$GH_STUB_DIR
printf '%s\\n' "$*" >>"$dir/calls.log"
filter=
method=GET
paginate=
head=
args=()
while [ $# -gt 0 ]; do
  case $1 in
    --jq) filter=$2; shift 2 ;;
    -X) method=$2; shift 2 ;;
    --head) head=$2; shift 2 ;;
    --paginate) paginate=1; shift ;;
    -f | --repo | --app | --state | --base | --limit | --json | --match-head-commit) shift 2 ;;
    --silent | --squash | --auto) shift ;;
    -*) echo "gh stand-in: unexpected flag $1" >&2; exit 2 ;;
    *) args+=("$1"); shift ;;
  esac
done
page() {
  # Without a filter gh prints the response as it came, and the pages of a paginated call
  # back to back.
  if [ -n "$filter" ]; then
    jq -r "$filter" "$1"
  else
    cat "$1"
  fi
}
refuse() {
  if [ -f "$dir/$1.fail" ]; then
    echo "gh: refused (HTTP 422)" >&2
    exit 1
  fi
}
serve() {
  refuse "$1"
  if [ -n "$paginate" ] && [ -f "$dir/$1.1.json" ]; then
    # With --paginate, gh runs the filter on each page.
    for file in "$dir/$1".[0-9].json; do
      page "$file"
    done
  elif [ -f "$dir/$1.json" ]; then
    page "$dir/$1.json"
  else
    echo "gh: Not Found (HTTP 404)" >&2
    exit 1
  fi
}
merged() {
  jq '.state = "closed" | .merged = true' "$1" >"$1.new"
  mv "$1.new" "$1"
}
case "\${args[0]} \${args[1]}" in
  "pr list") if [ -n "$head" ]; then serve list-head; else serve list; fi ;;
  "pr merge")
    refuse "merge-\${args[2]}"
    # What gh does with --auto when nothing is left to wait for: it merges, and main moves.
    if [ -f "$dir/merge-\${args[2]}.now" ]; then
      pull=$dir/pulls-\${args[2]}.json
      sha=$(jq -r '.head.sha' "$pull")
      merged "$pull"
      echo '{"behind_by":1}' >"$dir/compare-main...$sha.json"
      echo >"$dir/pulls-\${args[2]}-update-branch.fail"
    fi
    ;;
  "api user") serve user ;;
  "api repos/$REPO/"*)
    name=\${args[1]#"repos/$REPO/"}
    name=\${name%%\\?*}
    name=\${name//\\//-}
    if [ "$method" = GET ]; then
      serve "$name"
    else
      # Auto-merge landing between a step's read of the pull request and its update.
      if [ -f "$dir/$name.lands" ]; then
        merged "$dir/\${name%-update-branch}.json"
      fi
      refuse "$name"
    fi
    ;;
  *) echo "gh stand-in: unexpected call $*" >&2; exit 2 ;;
esac
`

const stubDir = mkdtempSync(join(tmpdir(), 'workflow-gh-'))
const standIn = join(stubDir, 'gh')
writeFileSync(standIn, GH)
chmodSync(standIn, 0o755)

// A native jq for Windows ends its lines with a carriage return unless it is told not to,
// which no step can be expected to do for a runner it never sees. There, a jq that passes the
// flag stands in front of the real one.
if (process.platform === 'win32') {
  const real = spawnSync('bash', ['--noprofile', '--norc', '-c', 'command -v jq'], { encoding: 'utf8' }).stdout.trim()
  if (real) writeFileSync(join(stubDir, 'jq'), `#!/usr/bin/env bash\nexec "${real}" --binary "$@"\n`)
}

// Every step starts through this, so that none runs unless the gh that PATH finds is the
// stand-in.
const guard = join(stubDir, 'guard.sh')
writeFileSync(guard, '[ "$(command -v gh)" -ef "$GH_STAND_IN" ] || { echo "the gh on PATH is not the stand-in" >&2; exit 97; }\n[ $# -eq 0 ] || exec bash -e "$1"\n')
const probe = join(stubDir, 'probe.sh')
writeFileSync(probe, 'command -v jq >/dev/null\n')

// The token is a placeholder so that a real gh, were one ever to run, could not act on the
// repository.
function environment(extra) {
  const env = { ...process.env, GH_STAND_IN: standIn, GH_TOKEN: 'none', REPO, ...extra }
  const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'
  env[key] = stubDir + delimiter + (env[key] ?? '')
  return env
}

// The workflows run on ubuntu-latest, so on a Linux runner these tests must run. Anywhere
// else they need a bash that reads host paths, has jq, and finds the stand-in first, which Git
// Bash on Windows does and the WSL launcher that a plain Windows PATH finds first does not.
const usable = [probe, guard].every(file => spawnSync('bash', ['--noprofile', '--norc', file], { env: environment({}) }).status === 0)
const required = process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux'
export const skip = usable || required ? false : 'needs bash and jq on PATH, and the stand-in gh ahead of any other'

let scripts = 0

// `files` maps a scenario file name to its content, JSON unless it is a string. The result has
// the exit status, the output, every gh call, what the step wrote to GITHUB_OUTPUT, and the
// empty directory it ran in, where anything it wrote by a relative path is found.
export function runStep(script, { files = {}, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-step-'))
  const workspace = mkdtempSync(join(tmpdir(), 'workflow-workspace-'))
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value))
  const scriptFile = join(stubDir, `step-${++scripts}.sh`)
  writeFileSync(scriptFile, script)
  const output = join(dir, 'github-output')
  writeFileSync(output, '')
  // A step that names no shell runs as `bash -e {0}`.
  const r = spawnSync('bash', [guard, scriptFile], { encoding: 'utf8', cwd: workspace, env: environment({ GH_STUB_DIR: dir, GITHUB_OUTPUT: output, ...env }) })
  const log = join(dir, 'calls.log')
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  const outputs = Object.fromEntries(readFileSync(output, 'utf8').split(/\r?\n/).filter(Boolean).map(line => line.split(/=(.*)/s).slice(0, 2)))
  return { status: r.status, out: r.stdout + r.stderr, calls, outputs, workspace, changes: calls.filter(c => c.startsWith('pr merge') || c.includes('-X PUT')) }
}

// A time this many days ago, in the form the API gives.
export const daysAgo = days => new Date(Date.now() - days * 86400e3).toISOString().replace(/\.\d+Z$/, 'Z')
