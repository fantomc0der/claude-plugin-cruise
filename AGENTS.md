# cruise: contributor instructions

cruise is a Claude Code plugin. It bundles a skill (`skills/cruise/`), three agent definitions (`agents/`), a zero-dependency Node CLI (`bin/cruise`, source in `src/`) that owns the run state and the settings hooks, and a mod (`hooks/register.tsx`) that draws the run and answers `/helm`. `docs/design.md` is the design; keep it current when behavior changes.

## Layout rules the plugin loader imposes

- This file is `AGENTS.md` at the repo root, where Copilot, Codex, and other tools look, and `.claude/CLAUDE.md` is one line that imports it for Claude Code. Do not add a root `CLAUDE.md`: the plugin does not load one, and `claude plugin validate --strict` fails on it.
- `bin/` is on the Bash tool PATH while the plugin is enabled, which is how the skill calls `cruise` as a bare command.
- `skills/cruise/SKILL.md` becomes `/cruise:cruise`; `agents/*.md` become `cruise:<name>`.
- `hooks/hooks.json` holds both the settings hooks (Stop, UserPromptSubmit, SessionStart, all routed to `bin/cruise hook <event>`) and the `modules` entry for the mod.
- The mod has no Node APIs. Anything that needs a process goes through `$.process.run` with an absolute path under `$.plugin.root`.

## How the pieces fit

- `bin/cruise` calls `dispatch` in `src/cli.mjs`, which parses one subcommand and calls one function in `src/run.mjs`. `run.mjs` holds every state transition, the phase guards, the limits, and the two strings the model reads most: `summary` and `nextStep`, shared by `cruise status` and the Stop hook.
- `src/hooks.mjs` holds the three settings hooks as functions from a hook payload to the hook's JSON output, or `null` to stay silent. `src/plan.mjs` reads and rewrites the `## Tasks` checklist of `.cruise/plan.md`. `findRoot` in `src/paths.mjs` picks the directory a run lives in (the nearest ancestor that holds a run, else the git top level, else the working directory) for the CLI and the hooks alike; `locateRunFile` in the mod repeats the ancestor walk through `$.fs`.
- Progress is `rev`. `writeRun` bumps it on every CLI mutation, and the Stop hook counts stops at an unchanged `rev` to choose between a nudge and parking the run as `stalled`. The hooks' own bookkeeping writes with `bump: false`, so a mutation that does not go through `writeRun` reads as no progress.
- A run belongs to one session through `session_id`. The hooks and the mod ignore a run bound to another session, and an unbound run is claimed by the first Stop hook that sees it.
- The mod polls `run.json` every 3 seconds for the status line, the toasts, and the pane, and changes state only by running the CLI. Its pure helpers live in `hooks/lib/view.ts`. `types/index.d.ts` is the mod's view of `run.json`, so a field the mod reads is added there too.
- `scripts/` (the release tooling) and `bench/` do not ship, and each has its own test file under `tests/unit`.

## Working on it

- Run the plugin from the checkout: `claude --plugin-dir .` (hot reloads the mod on each turn in an interactive session).
- Validate before every commit: `npm run validate` (`claude plugin validate . --strict`). `npm run check` runs everything CI does: validate, unit tests, type check, mod tests, release check.
- Unit tests: `npm test` (`node --test` over `tests/unit`). One file: `node --test tests/unit/hooks.test.mjs`; one test: add `--test-name-pattern "<part of its name>"`. `project()` in `tests/unit/helpers.mjs` makes a temporary project and spawns the real `bin/cruise`, with a hook's payload on stdin the way Claude Code sends it.
- Mod tests: `npm run test:mod` (`claude plugin test .`, which runs every `*.test.ts` under the folder against a mocked engine from `claude-code/testing`; it has no filter).
- CI runs the checks on Ubuntu and Windows, and the unit tests once more under Git Bash, so paths in the CLI, the mod, and the tests handle both separators.
- Two more workflows run Claude on pull requests. `claude-review.yml` reviews every pull request from a branch of this repository that is not a draft and not Dependabot's, once the other checks on the commit are green. `claude-fix.yml` answers a comment or review that mentions `@claude`, from an owner, member, or collaborator, by pushing commits to the pull request. Each sets a `--permission-mode` that makes its `--allowedTools` list a limit: a command that is neither on the list nor plainly read-only is denied, so the review never runs a pull request's code and a fix runs only the checks its list names. The review prompt's repository-specific checks restate the conventions below, so change the two together.
- Benchmark: `/bench`, the project skill in `.claude/skills/bench/`, drives `node bench/bench.mjs` to compare the working tree with `main` or a plain prompt on cost and hidden tests. Runs spend real money, so it prices them and asks first. Neither `bench/` nor the skill ships with the plugin.
- Type check: `npm run typecheck` (`tsc -p .`) against `types/vendor/claude-code.d.ts`, the engine's own declaration files for `claude-code` and `claude-code-tools` concatenated. Refresh it after a Claude Code bump from `.claude-plugin/types/`, which the engine writes beside the mod on an interactive `claude --plugin-dir .` load (that folder is gitignored), and bump `CLAUDE_CODE_VERSION` in `ci.yml` and the install step in `claude-fix.yml` to match its first line.

## Conventions

- Zero runtime dependencies. `typescript` is the only dev dependency.
- The token budget is the product. Every line in `skills/cruise/SKILL.md`, `agents/*.md`, and every string the hooks hand to the model is paid for on every run. Add a line only when a run goes wrong without it, and say what to do, not why.
- Mod rules the validator enforces: `$.env.get` takes string literals; a helper that receives the engine interface must be a top-level function declaration in `hooks/register.tsx`, never an import; a hook that refuses something carries a `.catch` that still refuses.
- The CLI is the only writer of `.cruise/run.json`. Hooks read it and go through the same `src/` functions. Every subcommand prints one JSON document on stdout with `--json`, a short text summary otherwise, and `{ "error": { "code", "message", "hint" } }` on stderr with exit 1 on failure (2 for usage).
- Hook subcommands (`cruise hook stop|prompt|session-start`) never fail the event: on any error they print nothing and exit 0.
- The same facts are written in several places, so change them together. Subcommands: `HELP` in `src/cli.mjs`, the README's CLI block, and the skill's calls. Limits: `DEFAULTS` in `src/run.mjs`, the skill's verify and review steps, and the tables in the README and `docs/design.md`. `/helm`: `HELP` and `argumentHint` in the mod, and the README's table. Sizes of the skill and agents: the "Pieces" and comparison tables in `docs/design.md`.
- `main` takes only squash-merged pull requests with both `check` jobs and the `changelog and version gate` green on an up-to-date branch. Work on a branch.
- Prose in markdown is never hard-wrapped; one paragraph is one line.
- Source comments describe current behavior, never the history of an edit.
- Do not touch whitespace on lines you are not otherwise changing. Do not run repo-wide formatters.
- Commit messages use conventional prefixes (`feat:`, `fix:`, `docs:`, `ci:`, `test:`, `chore:`).

## Versioning and release

- Versions move at release time, not per PR. A PR that changes what ships (`src/`, `bin/`, `hooks/` outside tests, `skills/`, `agents/`, `plugin.json`, `types/index.d.ts`) adds an entry to `changelog/unreleased.md`, or rewords the one it follows up on, under a Keep a Changelog heading (`### Added`, `### Changed`, `### Fixed`). The `changelog and version gate` (`release-gate.yml`) fails without that, and fails when a released version's file is modified, deleted, or renamed. The `skip-changelog` label waives both, for a change that owes no entry, a correction to released notes, or the revert of a release; adding or removing it reruns the gate. To run the gate locally: `node scripts/check-release.mjs --base origin/main`, with `SKIP_CHANGELOG=1` for the label.
- Each release has its own file, `changelog/<version>.md`, which is also the body of its GitHub release. `CHANGELOG.md` is only an index of them, and the release script is its only writer. Never edit a released version's file to add new work.
- `version` in `.claude-plugin/plugin.json`, `package.json`, and `package-lock.json` must match, and the newest file under `changelog/` must be for that version. `npm run check:release` verifies this locally and in CI.
- To release, on a clean `main` run `npm run release -- <major|minor|patch|x.y.z>` (`--dry-run` previews, `--local` only writes the files). Keep the `--`: without it npm takes the flags for itself, so the script refuses a `--dry-run` it never received and any option it does not know. It fast-forwards a `main` that is behind `origin/main`, branches `release/vX.Y.Z`, bumps the three manifests, moves `changelog/unreleased.md` into `changelog/X.Y.Z.md`, runs the release check and the unit tests, opens the PR `chore: release vX.Y.Z`, goes back to `main`, turns on auto-merge, waits for it to land, and waits for the release to appear.
- Any run that would merge or publish something, a resumed one included, first says what it is about to do and asks once. `--yes` answers, and a run without a terminal needs it.
- After an interruption, run it again with the version, `npm run release -- X.Y.Z`, as its messages say: a keyword would count from wherever `main` is by then. A release PR that is still open is waited on, and a version that merged without being published is published, before anything new is cut and whatever argument is given, so a second release PR never opens beside the first. It discards nothing for you. A release branch left without a PR, a release PR that conflicts with `main` (a changelog entry landed after the cut), or a draft release for the tag stops it with the commands that clear it.
- Merging the release PR is what publishes: `release.yml` runs on `main` when a `changelog/<version>.md` changes, and `node scripts/release.mjs publish` tags the commit that added that file `vX.Y.Z` (the release PR's merge commit, however far `main` has moved since) and creates the GitHub release if that version is not out yet. Finding that commit takes the full history, hence `fetch-depth: 0` in the workflow. Nobody pushes a tag by hand. Starting the workflow from the Actions tab retries a publish that failed; if GitHub refuses the workflow token the tag (a 403, explained at the top of `release.yml`), run `node scripts/release.mjs publish` on an up-to-date `main` instead.
