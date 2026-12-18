# Benchmark

A small harness that runs the same request through different setups (a plain prompt, a plain prompt with one sentence of advice, cruise, oh-my-claudecode's autopilot) in headless Claude Code sessions, and measures what each one cost and what it produced. `docs/benchmark.md` is what the first full benchmark found. Nothing here ships with the plugin.

In a Claude Code session in this checkout, `/bench` (the project skill in `.claude/skills/bench/`) plans a comparison, prices it, runs it, and reads the report. Everything it does goes through one command, which works on its own too:

```bash
node bench/bench.mjs run --tasks notes --arms cruise,cruise@main --reps 2 --dry-run
```

Runs cost real money: about $7.50 for `bare`, `hint`, and `cruise` once over all four tasks with an Opus lead. `--dry-run` prints the runs and an estimate from the earlier runs' costs without starting anything.

## How it works

The benchmark measures how a setup handles a coding request, so each task under `tasks/` is a small practice project plus a request to change it. Nothing in the harness uses those projects as a service: the HTTP endpoints and CLI commands that `tasks/notes` and `tasks/backlog` mention belong to a toy notes app that exists only to be worked on. The four tasks differ in size and shape: `duration` adds one function to a tiny library, `habits` builds a CLI from an empty directory, `notes` renames a field across a small HTTP service and adds two endpoints, and `backlog` is a 20-item ticket against the same service.

A run goes like this:

1. `gate` proves each task can tell good work from bad: the hidden cases all pass with `reference/` laid over the fixture, and some fail with `naive/` laid over it.
2. For each task, arm, and repetition, `fixture/` is copied into a fresh git repository outside this checkout and committed as the base.
3. A headless `claude -p` session starts in that directory with `request.md` as its prompt, wrapped as the arm prescribes (plain, with the hint, or behind `/cruise:cruise`), and works until it stops.
4. The harness measures what the session left behind: cost, turns, and tool calls from its transcript, the diff against the base, the project's own test command, and the task's `hidden.mjs`, which imports the changed project or runs its CLI and asserts the behaviour the request asked for (for `notes`, it starts the server in-process and sends it real HTTP requests).
5. `report` turns every run's `result.json` into tables that compare the arms.

Hidden cases usually pass for every arm, so they catch failures more than they rank quality. For that, `pack` puts the diffs under random codes, judges score them blind by following `judge.md`, and `scores` decodes the result.

## Commands

| Command | What it does |
| :- | :- |
| `run` | Plans one run per task, arm, and repetition, checks the tasks, snapshots the plugin, runs the sessions (three at a time), and prints the report |
| `gate` | Checks a task before money is spent on it: every hidden case passes on the reference solution and some fail on the naive one |
| `report` | Tables from every finished run under a runs directory, or from a saved data file; `--save <file>` writes the data file |
| `rescore` | Re-runs the hidden cases against every finished run, after a suite has changed |
| `pack` | Diffs under random codes for blind judging, with the key kept outside the pack |
| `scores` | The judges' scores as tables, decoded with the key |

`run` takes `--tasks a,b` (default: all), `--arms` (default `bare,cruise`), `--reps <n>`, `--model <id>` for the lead (default `claude-opus-5-5`), `--out <dir>` (default: a new directory under the system temp directory), `--concurrency <n>`, and `--budget <usd>` as the cap on each run. Repeating a command with the same `--out` runs only what did not finish.

| Arm | What runs |
| :- | :- |
| `bare` | The request as a plain prompt |
| `hint` | The request plus one sentence: plan, test, and review your own diff |
| `cruise` | `/cruise:cruise <request>` with the plugin from this working tree, uncommitted edits included |
| `cruise@<ref>` | The same with the plugin as of a git ref, for example `cruise@main` |
| `omc` | `/oh-my-claudecode:autopilot <request>`, loaded for the session only from the clone named by `--omc <dir>` |

## Layout

| Path | What it is |
| :- | :- |
| `bench.mjs` | The entry point; the scripts in `lib/` are its commands |
| `tasks/<task>/request.md` | The request, given verbatim to every arm |
| `tasks/<task>/fixture/` | The starting project, committed as the base of each run |
| `tasks/<task>/hidden.mjs` | Acceptance cases the model never sees; each quotes the request sentence it follows from |
| `tasks/<task>/reference/`, `naive/` | A correct solution and a hasty one, as overlays on the fixture, for the gate |
| `judge.md` | The instructions a blind judge follows |
| `results/` | The record of the first benchmark: the plan, judging rules, and addenda as they were committed before the runs they govern (they name the scripts by the paths they had then), one line per run in `runs.json`, the full report, and the judges' scores with the key that decodes them |

Each run leaves `<out>/runs/<task>/<arm>-<rep>/` with `work/` (the project), `transcript.jsonl`, `diff.patch`, `hidden.json`, `report.md` (the session's last message), and `result.json`.

## What a run controls

Every session gets `--setting-sources project`, `--strict-mcp-config`, `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`, and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, so user settings, installed plugins, MCP servers, CLAUDE.md files, and memory are the same (absent) on any machine, and the session's `init` record is saved to prove it. Permissions are `acceptEdits` plus an allowlist of the built-in tools; any denial is recorded in `result.json`. Cost and token counts come from the session's own result record, which includes subagents.

Runs live outside any git repository, and the plugin arms get a copy of the plugin without `bench/`, so no session can read the hidden cases; `run` refuses an `--out` inside a repository.

The oh-my-claudecode arm has its update check and notifications turned off by environment and its global state moved under the run directory. It still writes a few cache files under `~/.claude/.omc/` and prunes `~/.claude/.session-stats.json`; back both up before and compare after.
