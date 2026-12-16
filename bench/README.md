# Benchmark

A small harness that runs the same request through different setups (a plain prompt, a plain prompt with one sentence of advice, cruise, oh-my-claudecode's autopilot) in headless Claude Code sessions, and measures what each one cost and what it produced. `PREREGISTRATION.md` is the plan written before the first run, `JUDGING.md` the judging rules written before the first judge, `ADDENDUM.md` what was added along the way (each part written before its runs), and `docs/benchmark.md` the results. Nothing here ships with the plugin.

## Layout

| Path | What it is |
| :- | :- |
| `tasks/<task>/request.md` | The request, given verbatim to every arm |
| `tasks/<task>/fixture/` | The starting project, committed as the base of each run |
| `tasks/<task>/hidden.mjs` | Acceptance cases the model never sees; each quotes the request sentence it follows from |
| `tasks/<task>/reference/`, `naive/` | A correct solution and a hasty one, as overlays on the fixture, for the gate |
| `gate.mjs` | Checks a task before money is spent on it: every hidden case passes on the reference and some fail on the naive solution |
| `run.mjs` | One run: fresh git repository outside this checkout, one headless session, then the measurements |
| `rescore.mjs` | Re-runs the hidden cases against every finished run |
| `report.mjs` | Tables from every run's `result.json`; `--save` copies the per-run records |
| `judge-pack.mjs` | Diffs under random codes for blind judging, with the key kept outside the pack |
| `results/` | The per-run records behind `docs/benchmark.md`, the full report, and the judges' scores with the key that decodes them |

## Running it

Runs cost real money: a full pass of three arms over three tasks was about $5 with an Opus lead. Keep the runs directory outside any git repository so each run finds its own project root, and give the plugin arms a copy of the plugin that does not contain `bench/`, so no session can read the hidden cases.

```bash
node bench/gate.mjs duration habits notes

mkdir -p /tmp/cruise-plugin && git archive HEAD .claude-plugin agents bin hooks skills src package.json | tar -x -C /tmp/cruise-plugin

node bench/run.mjs --task notes --arm bare   --rep 1 --runs /tmp/cruise-runs
node bench/run.mjs --task notes --arm hint   --rep 1 --runs /tmp/cruise-runs
node bench/run.mjs --task notes --arm cruise --rep 1 --runs /tmp/cruise-runs --plugin /tmp/cruise-plugin

node bench/report.mjs --runs /tmp/cruise-runs
```

`--model <id>` changes the lead (default `claude-opus-5-5`), `--label <name>` names a variant of an arm (a different plugin copy or model), and `--budget` and `--turns` set the caps passed to `claude -p`.

## What a run controls

Every session gets `--setting-sources project`, `--strict-mcp-config`, `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`, and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, so user settings, installed plugins, MCP servers, CLAUDE.md files, and memory are the same (absent) on any machine, and the session's `init` record is saved to prove it. Permissions are `acceptEdits` plus an allowlist of the built-in tools; any denial is recorded in `result.json`. Cost and token counts come from the session's own result record, which includes subagents.

The oh-my-claudecode arm loads a clone for the session only (`--plugin-dir`), with its update check and notifications turned off by environment and its global state moved under the run directory. It still writes a few cache files under `~/.claude/.omc/`; compare that directory before and after.
