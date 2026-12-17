---
name: bench
description: Benchmark cruise by running the tasks in bench/ through headless sessions (a plain prompt, cruise from this working tree, cruise from another git ref, autopilot) and comparing cost and hidden-test results. Use when asked to benchmark, measure, or compare cruise, or to find out what a change to the skill, agents, hooks, or CLI costs. Runs spend real money.
argument-hint: "[tasks] [arms] [reps] [model], e.g. notes, cruise against main, twice"
---

# bench

`node bench/bench.mjs` is the only entry point. `bench/README.md` says what a run controls and measures; read it only if a result needs explaining.

## 1. Scope

Take tasks, arms, repetitions and model from the request. Where it does not say:

- Tasks: `duration` (one function), `habits` (greenfield CLI), `notes` (rename across 13 files plus endpoints), `backlog` (20-item ticket). Pick the smallest set that answers the question; `notes` is the usual one, `backlog` when subagents matter.
- Arms: `bare` (plain prompt), `hint` (plain prompt plus one sentence of advice), `cruise` (this working tree, uncommitted edits included), `cruise@<ref>` (the plugin as of that git ref), `omc` (autopilot, needs `--omc <clone of oh-my-claudecode>`). For a change to the plugin: `cruise,cruise@main`.
- Repetitions: 2. One run cannot tell a difference from noise.
- Model: the default lead is `claude-opus-5-5`; `--model <id>` changes it.

## 2. Price it, then ask

```bash
node bench/bench.mjs run --tasks notes --arms cruise,cruise@main --reps 2 --dry-run
```

Show the user the run count and the estimate and wait for a yes, unless they already named a budget that covers it. `--budget <usd>` caps each run (default 10).

## 3. Run

The same command without `--dry-run`, with `run_in_background: true`. It checks the tasks against their reference solutions, snapshots the plugin, runs three sessions at a time (`--concurrency`), and prints the report and the runs directory. Expect two to ten minutes a run. Output goes outside the repository; pass `--out <dir>` to choose where, and the same `--out` again to run only what did not finish.

## 4. Read the report

- A hidden case missed: name it, then read that run's `diff.patch` and `transcript.jsonl` to say why.
- `Ended` not "on its own", any `Denials`, or `Nudges` above zero on a cruise run: report it; the run did not go as designed.
- Cost: give each arm's mean and its ratio to the arm it is compared with. A gap smaller than the spread between an arm's own repetitions is not a finding; say "no difference shown".
- `bench/results/runs.json` holds the earlier runs (`node bench/bench.mjs report --data bench/results/runs.json`), and `docs/benchmark.md` what they showed.

## 5. Judge the diffs, when quality is the question

Hidden suites usually come out full for every arm, so a quality claim needs readers. Only when the user asks for it or agrees to it:

```bash
node bench/bench.mjs pack --runs <out>/runs --out <out>/pack
```

Spawn one Opus subagent per task. Its whole prompt: follow `<out>/pack/judge.md` on `<out>/pack/<task>` and write the JSON to `<out>/judged/<task>.json`, all three as absolute paths. Never give a judge the key file, a run label, or a path under `bench/tasks`. Then:

```bash
node bench/bench.mjs scores --judged <out>/judged --key <out>/pack.key.json
```

Two arms differ on a criterion only when they are a full point apart in the same direction in every repetition. Reproduce a blocking defect yourself before reporting it.

## 6. Report

Lead with the answer to what was asked, then the tables. Leave `bench/results/` and `docs/benchmark.md` alone unless the user asks to publish the runs as the new record; then `node bench/bench.mjs report --runs <out>/runs --save bench/results/runs.json` and update the document to match.

After changing a task's `hidden.mjs`: `node bench/bench.mjs gate <task>`, then `node bench/bench.mjs rescore --runs <dir>` so earlier runs are scored by the same suite.
