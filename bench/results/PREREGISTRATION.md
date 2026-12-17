# Benchmark plan, written before the first run

This file was committed before any benchmark run was started. It fixes what is compared, what is measured, and what will count as a finding, so the write-up cannot pick its conclusions after seeing the numbers. Deviations made while running are listed at the end of `docs/benchmark.md`, not edited in here.

## Question

Does cruise earn its cost? Two claims are under test: that a cruise run produces better work than asking the same model directly, and that it does the job of oh-my-claudecode's autopilot for a fraction of the tokens.

## Arms

Every arm gets the same request text, the same pinned lead model (`claude-opus-5-5`, default effort), the same tool allowlist, the same turn and budget caps, and the same closing line: "Work autonomously until this is finished. Nobody is available to answer questions, so make reasonable decisions yourself."

| Arm | What runs |
| :- | :- |
| `bare` | The request as a plain prompt, no plugin |
| `hint` | The request plus one sentence: "Plan before you code, write tests for the new behaviour and run them, and review your own diff for bugs and security problems before you finish." |
| `cruise` | `/cruise:cruise <request>` with the plugin as it is on `main` |
| `omc` | `/oh-my-claudecode:autopilot <request>` with oh-my-claudecode 5.10.0 loaded for the session only, no setup step run. One run per task, on `notes` first, because of its cost |

`hint` is the control that matters most: if cruise does not beat one sentence of advice, its plan, verify, and review machinery adds nothing.

## Tasks

Three small Node projects with zero dependencies, each with a request that fixes the interface and states every rule in one sentence, and a hidden acceptance suite the model never sees. Every hidden case names the request sentence it follows from. Before any paid run, each suite must pass in full on a reference solution and fail in part on a hasty one (`node bench/gate.mjs`), and an independent reader maps every case to its sentence; cases that cannot be mapped are dropped.

| Task | Shape | Why it is here |
| :- | :- | :- |
| `duration` | Add one function to a tiny existing library | The small request, where cruise plans inline and its overhead is most visible |
| `habits` | A greenfield CLI with date rules | Several tasks' worth of new code with edge cases a quick pass misses |
| `notes` | A field rename across call sites plus a new export endpoint in an existing service with tests | A change where a missed call site or an unvalidated input ships a bug |

The `notes` traps (a missed call site, path traversal on a client-supplied name) are what cruise's reviewer checklist looks for. That favours cruise and is said here so the result can be read with it in mind.

## Measures

Per run, from the headless session's own result record and the files it left: billed cost in USD; tokens by model and by kind (input, output, cache read, cache write); API turns; wall time; hidden cases passed; whether the project's own tests exist and pass; files and lines changed; anything committed; dependencies added; permission denials; whether the run ended on its own. For cruise: lead turns spent on `cruise` CLI calls, each subagent spawn with its tokens, verify cycles, review rounds, Stop-hook nudges, forced phase moves.

After all runs, a blind judge (Opus) scores each run's diff on a fixed rubric with arm names and orchestration files removed, and a second judge (Sonnet) compares `hint` against `cruise` pairwise with the order swapped, to check for a judge that prefers its own model's code.

## Predictions

1. `duration`: cruise matches `hint` on hidden cases and costs more.
2. `habits` and `notes`: cruise passes at least as many hidden cases as `bare`, and more than `bare` on `notes`.
3. cruise costs more than `bare` and `hint` on every task.
4. cruise costs at most half of what oh-my-claudecode's autopilot does on the same task, with a hidden score within one case of it.
5. Every cruise run reaches `done` without a forced phase move and commits nothing.

## What counts as a finding

Two repetitions per cell cannot support statistics, so every run's raw numbers are shown and nothing is averaged away. A difference between two arms is called a finding only when it has the same direction in every pair of runs and is larger than the spread inside each arm. For cost that means a ratio of at least 1.5 with no overlap between the arms' runs. For hidden cases a difference of one case is noise. Anything else is reported as "no difference shown". A run that hits the budget or turn cap is reported as not finished at that cap, which is a cost result and not a quality one.

A run is repeated only when it failed before the model's first turn (an API or harness error); the failed attempt is still listed.

## Order and budget

Total spend is capped near $60. The order gets an answer early and stops wherever the money runs out: (1) isolation probe and gates; (2) `bare`, `hint`, `cruise` on `notes`; (3) the same on `duration` and `habits`; (4) a second repetition of every core cell; (5) oh-my-claudecode on `notes`, then `habits` if money is left; (6) judging; (7) any change made to cruise because of these runs, re-run on the same tasks.

Step 7 is in-sample: a cruise tuned on these tasks and re-measured on them will look better than it is. Its numbers are labelled that way.
