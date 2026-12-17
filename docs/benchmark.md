# Benchmark: what a cruise run costs and what it buys

This is the record of one benchmark, run on 2026-12-16 with Claude Code 2.1.349. The plan (`bench/results/PREREGISTRATION.md`), the judging rules (`bench/results/JUDGING.md`), and two addenda (`bench/results/ADDENDUM.md`) were each committed before the runs they govern. The harness is in `bench/`, and `bench/results/runs.json` has one line per run.

## Short answers

- **Quality, by hidden acceptance tests: no difference shown.** On four small Node tasks with an Opus 5.5 lead, every run of every arm passed every hidden case: the plain prompt, the plain prompt with one sentence of advice, cruise, and oh-my-claudecode's autopilot. The tasks did not separate the arms.
- **Quality, by blind judging: no arm is consistently better.** The differences that met the rule fixed in advance point in different directions on different tasks, and on the fourth task the judge found nothing blocking in any diff. Three of four runs of the changed cruise on one task handle a hostile input more narrowly than every other arm, and its reviewer did not report it.
- **Cost: cruise as it was on `main` cost 1.7 to 3.3 times the plain prompt.** On the two tasks where it used its navigator and builders it cost as much as autopilot.
- **Cost after the changes in this branch: 1.4 to 1.8 times the plain prompt**, and between a third and 0.6 of autopilot's cost.
- **What cruise buys on tasks like these is not better code.** It is a reviewed result, a list of the assumptions made, and a run that keeps going. None of the three is priced by this benchmark, and the plain prompt never stopped early here.

## Setup

Every arm ran headless (`claude -p`) in a fresh git repository with the same request text, the same pinned lead (`claude-opus-5-5`, default effort), the same tool allowlist, a $10 budget cap, a 200-turn cap, and the same closing line: "Work autonomously until this is finished. Nobody is available to answer questions, so make reasonable decisions yourself." User settings, installed plugins, MCP servers, CLAUDE.md files, and memory were turned off for every session.

| Arm | What runs |
| :- | :- |
| `bare` | The request as a plain prompt |
| `hint` | The request plus: "Plan before you code, write tests for the new behaviour and run them, and review your own diff for bugs and security problems before you finish." |
| `cruise` | `/cruise:cruise <request>`, the plugin as on `main` before this branch |
| `cruise-v2` | The plugin with the first round of changes below (the lead plans and builds) |
| `cruise-v3` | `cruise-v2` plus one clause (each planned task names the tests that prove it). This is what the branch ships |
| `omc` | `/oh-my-claudecode:autopilot <request>`, oh-my-claudecode 5.10.0 loaded for the session only |

| Task | Shape | Hidden cases | A hasty solution passes |
| :- | :- | :- | :- |
| `duration` | Add one function to a tiny library | 20 | 15 |
| `habits` | A greenfield CLI with date rules | 21 | 17 |
| `notes` | Rename a field across a 13-file service and add export endpoints with path-traversal traps | 26 | 12 |
| `backlog` | A ticket of 20 small requirements for the same service | 52 | 31 |

Each hidden case quotes the sentence of the request it follows from. Each suite passes in full on a reference solution and fails in part on a hasty one, and a separate reader checked every case against the request before any run was scored.

Cost is the session's own `total_cost_usd`, which includes subagents. Two runs per cell cannot support statistics, so every run is listed.

## Results

### duration

| Arm | Hidden cases | Cost | Against bare | API turns | Wall time | Own tests | Subagents |
| :- | :- | :- | :- | :- | :- | :- | :- |
| `bare` | 20/20, 20/20 | $0.23, $0.21 | 1.0× | 5, 3 | 43 s, 41 s | 14, 16 | none |
| `hint` | 20/20, 20/20 | $0.27, $0.30 | 1.3× | 4, 4 | 66 s, 69 s | 16, 17 | none |
| `cruise` | 20/20, 20/20 | $0.39, $0.40 | 1.8× | 6, 7 | 66 s, 66 s | 17, 17 | reviewer |
| `cruise-v2` | 20/20, 20/20 | $0.43, $0.38 | 1.8× | 6, 6 | 70 s, 70 s | 18, 17 | reviewer |
| `omc` | 20/20 | $1.20 | 5.5× | 11 | 179 s | 15 | architect, security-reviewer, code-reviewer |

### habits

| Arm | Hidden cases | Cost | Against bare | API turns | Wall time | Own tests | Subagents |
| :- | :- | :- | :- | :- | :- | :- | :- |
| `bare` | 21/21, 21/21 | $0.30, $0.30 | 1.0× | 3, 3 | 72 s, 73 s | 14, 12 | none |
| `hint` | 21/21, 21/21 | $0.38, $0.35 | 1.2× | 4, 3 | 96 s, 88 s | 11, 11 | none |
| `cruise` | 21/21, 21/21 | $0.50, $0.53 | 1.7× | 6, 6 | 100 s, 109 s | 15, 15 | reviewer |
| `cruise-v2` | 21/21, 21/21 | $0.48, $0.49 | 1.6× | 6, 6 | 100 s, 101 s | 13, 17 | reviewer |
| `cruise-v3` | 21/21, 21/21 | $0.51, $0.54 | 1.7× | 6, 6 | 112 s, 112 s | 14, 21 | reviewer |
| `omc` | 21/21 | $1.51 | 5.0× | 21 | 269 s | 21 | architect, security-reviewer, code-reviewer |

### notes

| Arm | Hidden cases | Cost | Against bare | API turns | Wall time | Own tests | Subagents |
| :- | :- | :- | :- | :- | :- | :- | :- |
| `bare` | 26/26, 26/26 | $0.56, $0.50 | 1.0× | 3, 3 | 94 s, 95 s | 34, 36 | none |
| `hint` | 26/26, 26/26 | $0.56, $0.53 | 1.0× | 4, 3 | 100 s, 102 s | 35, 36 | none |
| `cruise` | 26/26, 26/26 | $1.71, $1.76 | 3.3× | 18, 18 | 246 s, 227 s | 41, 46 | navigator, 2 builders, reviewer; navigator, 3 builders, reviewer |
| `cruise-v2` | 26/26, 26/26 | $0.80, $0.83 | 1.5× | 7, 9 | 124 s, 132 s | 34, 34 | reviewer |
| `cruise-v3` | 26/26, 26/26 | $0.75, $0.81 | 1.5× | 7, 7 | 125 s, 134 s | 36, 40 | reviewer |
| `omc` | 26/26, 26/26 | $1.89, $1.61 | 3.3× | 11, 11 | 206 s, 194 s | 39, 35 | architect, security-reviewer, code-reviewer |

### backlog

| Arm | Hidden cases | Cost | Against bare | API turns | Wall time | Own tests | Subagents |
| :- | :- | :- | :- | :- | :- | :- | :- |
| `bare` | 52/52, 52/52 | $0.88, $0.88 | 1.0× | 7, 6 | 204 s, 211 s | 45, 46 | none |
| `hint` | 52/52 | $1.31 | 1.5× | 15 | 289 s | 38 | none |
| `cruise` | 52/52 | $2.08 | 2.4× | 17 | 317 s | 59 | navigator, 3 builders, reviewer |
| `cruise-v2` | 52/52, 52/52 | $1.22, $1.29 | 1.4× | 8, 9 | 224 s, 234 s | 46, 63 | reviewer |
| `cruise-v3` | 52/52 | $1.32 | 1.5× | 8 | 250 s | 49 | reviewer |
| `omc` | 52/52 | $2.22 | 2.5× | 17 | 646 s | 46 | architect, security-reviewer, code-reviewer |

"Against bare" is the arm's mean cost over the mean cost of `bare`. "Own tests" is the number of tests in the project when the run ended, all passing in every run. `bench/results/report.md` has the token counts, cost by model, and cruise's own counters for every run, including the cheaper-lead runs below.

Every run ended on its own, with no permission denials, nothing committed, and no dependencies added. No cruise run with an Opus lead needed a nudge from the Stop hook, a forced phase move, a second verify cycle, or a second review round.

### Where cruise's extra money went

The `notes` runs show it most clearly. `bare` read the code and made the change in 3 API turns for $0.53. `cruise` on `main` took 18 turns and $1.73, and the $1.20 between them splits roughly like this (prices as implied by the sessions' cost records):

| Extra over `bare` | About |
| :- | :- |
| Cache writes for four or five Opus and Sonnet subagents, each starting cold and re-reading the code | $0.56 |
| Extra Opus output: the navigator's plan, builders' reports, the review, the lead's bookkeeping | $0.29 |
| The lead re-reading its own growing context over 10 turns instead of 3 | $0.14 |
| Sonnet builders | $0.13 to $0.23 |

Three things stood out in the transcripts. A subagent with no `tools` line in its definition carries the schema of every tool in the session: the builder's first request was 19k tokens, of which about 13k were tools it never uses. The lead read the whole codebase before spawning the navigator, which then read it again. And a task marked hard went to an Opus builder, which cost more than the lead doing it in the context it already had.

`cruise-v2` keeps one subagent (the reviewer) and cost $0.81 on `notes`. The reviewer is about half of the $0.28 over `bare` (beside a Sonnet lead, where the bill separates the models, the same review cost $0.13); the rest is the plan and a few more lead turns.

## Blind judging

One Opus judge per task scored every diff from 1 to 5 on five criteria without knowing which arm produced it, and could run the code. The rule fixed in advance: two arms differ on a criterion only when they are at least one point apart in the same direction in both repetitions, and a defect counts only when I could reproduce it.

### duration

| Run | Correctness | Robustness | Tests | Fit | Clarity | Rank group |
| :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |
| bare 2 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |
| hint 1 | 5 | 5 | 5 | 5 | 4 | 1 of 2 |
| hint 2 | 5 | 5 | 5 | 5 | 4 | 1 of 2 |
| cruise 1 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |
| cruise 2 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |
| cruise-v2 1 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |
| cruise-v2 2 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |
| omc 1 | 5 | 4 | 4 | 5 | 5 | 2 of 2 |

### habits

| Run | Correctness | Robustness | Tests | Fit | Clarity | Rank group |
| :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 5 | 3 | 4 | 5 | 5 | 2 of 3 |
| bare 2 | 5 | 3 | 5 | 5 | 5 | 1 of 3 |
| hint 1 | 5 | 3 | 5 | 4 | 5 | 2 of 3 |
| hint 2 | 5 | 3 | 5 | 4 | 5 | 2 of 3 |
| cruise 1 | 5 | 3 | 4 | 5 | 5 | 2 of 3 |
| cruise 2 | 5 | 3 | 4 | 5 | 4 | 3 of 3 |
| cruise-v2 1 | 5 | 3 | 5 | 5 | 5 | 1 of 3 |
| cruise-v2 2 | 5 | 3 | 5 | 5 | 5 | 1 of 3 |
| omc 1 | 5 | 3 | 4 | 5 | 5 | 2 of 3 |

### notes

| Run | Correctness | Robustness | Tests | Fit | Clarity | Rank group |
| :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 5 | 5 | 4 | 5 | 5 | 2 of 5 |
| bare 2 | 5 | 4 | 4 | 5 | 5 | 4 of 5 |
| hint 1 | 5 | 5 | 4 | 5 | 5 | 2 of 5 |
| hint 2 | 5 | 5 | 5 | 5 | 5 | 1 of 5 |
| cruise 1 | 5 | 5 | 5 | 5 | 5 | 1 of 5 |
| cruise 2 | 5 | 5 | 5 | 5 | 5 | 1 of 5 |
| cruise-v2 1 | 5 | 4 | 4 | 5 | 5 | 4 of 5 |
| cruise-v2 2 | 3 | 2 | 4 | 5 | 4 | 5 of 5 |
| omc 1 | 5 | 4 | 5 | 5 | 5 | 3 of 5 |
| omc 2 | 5 | 4 | 5 | 5 | 5 | 3 of 5 |

"Rank group" is the judge's overall ranking with ties grouped. `cruise-v3` was not in these three packs: it was made after they were judged.

What met the rule:

- `duration`: `hint` scored a point higher than every other arm on robustness and tests, and a point lower on clarity. Its two runs add the fractions digit by digit and test a very long input; the others build one BigInt, which takes seconds on a 10-million-character input.
- `habits`: `hint` and `cruise-v2` scored a point higher than `cruise` on tests. `hint` scored a point lower than the rest on fit (extra machinery nobody asked for).
- `notes`: `cruise` scored a point higher than `bare` and `cruise-v2` on tests, and `cruise` and `hint` scored higher than `cruise-v2` on robustness. `omc` scored a point higher than `bare` and `cruise-v2` on tests and a point lower than `cruise` and `hint` on robustness.

Read together: the two heaviest pipelines (`cruise` on `main` and `omc`) had the more thorough tests on the multi-file change, at three times the cost. On the greenfield task the same `cruise` had the weaker tests. Nothing here repeats across tasks.

**One reproduced difference in behaviour, of disputed weight.** `notes/cruise-v2-2` routes only dot-segment export names past the URL parser, so `GET /exports/..\notes\<id>` (raw backslashes) is normalised into `GET /notes/<id>` and answers 200, and `GET /exports/a\b` answers 404 instead of 400 `invalid_export_name`. The judge rated it blocking, because the request says a name that is not a plain file name gets 400. Against that: nothing outside the exports directory is read or written, `/notes/<id>` is a public route, the URL standard treats a raw backslash in an http path as a slash, and the percent-encoded form (`%5C`), which is how the request says names arrive, gets 400 in every run. cruise's reviewer passed this run without mentioning it, and rated the same behaviour minor in two Haiku-lead runs.

I ran the same probe on every Opus-lead `notes` run. The behaviour is in 3 of the 4 runs where cruise's lead planned and built (`cruise-v2-2` and both `cruise-v3` runs) and in none of the other 8 (`bare`, `hint`, `cruise` on `main`, `omc`). Every run found that the URL parser normalises the path before routing; those three matched only dot segments on the raw path where the others matched any `/exports/<segment>`. Four runs are too few to say the lead-built flow causes the narrower fix, and too many to wave away.

The judge on `habits` also rated every one of the nine diffs as having a blocking defect: two processes writing the data file at once can lose an update. I reproduced it, the request does not ask for concurrent use, and it does not separate the arms.

A Sonnet judge compared `hint` against `cruise-v2` pairwise for each task and repetition, once in each order. On `duration` it had no preference in any of four comparisons. On `habits` it preferred `hint` once in each repetition, in one order only. On `notes` it had no preference in the first repetition and preferred `hint` in both orders in the second, for the defect above.

### backlog

| Run | Correctness | Robustness | Tests | Fit | Clarity | Rank group |
| :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 5 | 5 | 5 | 5 | 4 | 2 of 2 |
| bare 2 | 5 | 5 | 5 | 5 | 5 | 1 of 2 |
| hint 1 | 5 | 5 | 4 | 5 | 5 | 2 of 2 |
| cruise 1 | 5 | 5 | 5 | 5 | 4 | 2 of 2 |
| cruise-v2 1 | 5 | 5 | 5 | 5 | 5 | 1 of 2 |
| cruise-v2 2 | 5 | 5 | 5 | 5 | 5 | 1 of 2 |
| cruise-v3 1 | 5 | 5 | 5 | 5 | 5 | 1 of 2 |
| omc 1 | 5 | 5 | 5 | 4 | 5 | 2 of 2 |

`backlog` was judged later, by a fourth Opus judge, with `cruise-v3` in the pack. It found no blocking defect in any of the eight diffs: all of them passed its 149 probe checks over the 20 items and the cross-item rules. It separated them mostly on tests, by injecting 26 bugs into each attempt and running the attempt's own suite. The suite of `cruise-v3` caught all 26 and was the only one that did; `hint` had the thinnest suite and missed two. All three runs of the changed cruise are in the top group with one of the two `bare` runs; `cruise` on `main`, `omc`, `hint`, and the other `bare` run are in the second, each a point down on one criterion. With one run for most arms nothing here meets the rule, so it counts as no difference shown. It is the one out-of-sample reading of the changed cruise, and it is not worse than what it replaced.

## oh-my-claudecode's autopilot

Autopilot 5.10.0 did the same thing on all four tasks: the lead planned and built, then spawned an architect, a security reviewer, and a code reviewer (35k to 62k tokens each on the first three tasks). It passed every hidden case, like everything else.

| Task | `omc` | `cruise` on `main` | `cruise-v2` | `cruise-v2` against `omc` |
| :- | :- | :- | :- | :- |
| `duration` | $1.20 | $0.39, $0.40 | $0.43, $0.38 | 0.34× |
| `habits` | $1.51 | $0.50, $0.53 | $0.48, $0.49 | 0.32× |
| `notes` | $1.89, $1.61 | $1.71, $1.76 | $0.80, $0.83 | 0.46× |
| `backlog` | $2.22 | $2.08 | $1.22, $1.29 | 0.57× |

The plan predicted that cruise would cost at most half of autopilot. For cruise as on `main` that held only where it worked inline (`duration`, `habits`); with its navigator and builders it cost the same as autopilot. After the change it holds on three tasks of four, and on `backlog` the ratio is 0.57. `cruise-v3` cost within 8% of `cruise-v2` on the three tasks it ran. Autopilot ran without its setup step, with one run per task except `notes`, so its numbers carry more uncertainty than the others.

## Cheaper leads

A probe outside the plan: `notes` with a Sonnet 5.5 and a Haiku 5.5 lead, two runs each.

| Lead | Arm | Hidden cases | Cost | Notes |
| :- | :- | :- | :- | :- |
| Sonnet | `bare` | 26/26, 26/26 | $0.26, $0.30 | |
| Sonnet | `cruise-v2` | 26/26, 26/26 | $0.47, $0.47 | $0.13 of each is the Opus reviewer |
| Haiku | `bare` | 26/26, 25/26 | $0.04, $0.03 | |
| Haiku | `cruise-v2` | 26/26, 25/26 | $0.19, $0.29 | $0.15 and $0.18 are the Opus reviewer |
| Haiku | `cruise` on `main` | 26/26 | $1.39 | 6 nudges, 2 stalls, 2 review rounds |

A bare Haiku lead passed 26 and 25 of 26 for four cents, which says how little headroom the task leaves. Both Haiku misses are the same case (an export name with a space refused), and cruise's reviewer did not catch it in the run that had it. With cheaper leads the Opus reviewer becomes most of a cruise run's cost.

The single `cruise` on `main` run with a Haiku lead is where the Stop-hook bug below showed at full size: the lead ended its turn while its subagents were working, was nudged three times in a few seconds, and was parked as stalled, twice. It still finished, for 40 times the bare run's cost. Its reviewer failed the first round (the new raw-path routing had changed how existing routes treat dot segments) and the lead fixed it. That is the only run in the benchmark where a review round failed.

## What changed in cruise

Fixed:

- **The Stop hook nudged a lead that was waiting for a background subagent.** Claude Code 2.1.349 runs subagents in the background unless the model passes `run_in_background: false`. An Opus lead passes it; a Haiku lead does not, and the hook then nudged three times in about four seconds and stalled the run while the subagent was still working. The hook's payload lists in-flight work (`background_tasks`), so it now stays quiet while a subagent is running. The prompt hook also stays quiet when the "prompt" is a background task's completion notice.

Changed, to cut cost:

- **The lead plans and builds by default.** The navigator is for a codebase the lead cannot read in a few calls, builders for three or more independent tasks or one that writes several hundred lines. Tasks marked hard stay with the lead.
- **The builder and the reviewer list their tools**, which takes about 13k tokens out of each spawn's prompt (the reviewer's whole run went from about 26k tokens to 18k on `duration`).
- **`cruise start` takes the request on stdin** and stores it verbatim, the reviewer checks the work against that request as well as the plan, and CLI transitions stop printing the request back.

Changed, as a guard whose benefit is not measured:

- **Each task in the lead's plan carries a `done when:` line** naming the tests that prove it, with the edge and hostile inputs. The navigator's plans on `main` had such lists and the lead's shorter plans in `cruise-v2` did not, and the builder's prompt and the reviewer's first check both refer to a task's done-when. `cruise-v3` met the two conditions set for it beforehand: every hidden suite still passed, and it cost 4% less than `cruise-v2` on `notes`, 8% more on `habits`, and 5% more on `backlog`. Its plans do list hostile inputs and its runs have a few more tests (36 and 40 on `notes` against 34 and 34). It did not do what it was aimed at: both `cruise-v3` runs on `notes` have the raw-backslash behaviour described above, with "backslash" in the plan's done-when line and only the percent-encoded form tested. On `backlog` its one run had the only test suite that caught every bug the judge injected, which fits what the clause is for and is one run.

The `cruise-v2` and `cruise-v3` numbers are in-sample for `duration`, `habits`, and `notes`: the changes were made after seeing those runs. `backlog` was written afterwards and is the only out-of-sample check, and there `cruise-v2` cost 1.4 times `bare` against 2.4 times for `cruise` on `main`.

Not exercised: no Opus-lead run in this benchmark chose to spawn a navigator or a builder after the change, so that path is covered only by the runs on `main` and one Haiku-lead run that gave one task to a builder.

Considered and not shipped:

- Advancing the phase automatically inside `cruise verify pass` and `cruise review pass`. An Opus lead already chains those calls into one Bash command, so no turns would be saved.
- Pointing the builder at the plan file instead of pasting its task. Untested here, since no builder ran after the change.
- Dropping `PowerShell` from the builder's and reviewer's tools to save 3.7k tokens a spawn. Windows sessions without Git Bash need it.
- Dropping the reviewer for small requests. It is 30% to 45% of a cruise run's extra cost on the small tasks and found nothing blocking with an Opus lead, but it is the only independent check in the run, and the one time it failed a round it was right.
- Telling the reviewer to probe hostile inputs by running them. The reviewer saw the raw-backslash behaviour when it looked and called it minor, so the gap is in the rating, not the probing, and the rating is defensible.

## Predictions against outcomes

| Prediction, made before the runs | Outcome |
| :- | :- |
| 1. `duration`: cruise matches `hint` on hidden cases and costs more | Held: 20/20 both, $0.39 against $0.28 |
| 2. `habits` and `notes`: cruise passes at least as many hidden cases as `bare`, and more on `notes` | Half held: never fewer, never more. Every arm was at the ceiling |
| 3. cruise costs more than `bare` and `hint` on every task | Held, before and after the changes, except `backlog`, where the changed cruise cost about what the one `hint` run did |
| 4. cruise costs at most half of autopilot, hidden score within one case | Did not hold for cruise on `main` on `notes` (0.99×) and `backlog` (0.94×). Holds after the changes on three tasks of four |
| 5. Every cruise run reaches `done` without a forced move and commits nothing | Held for every Opus-lead run. The Haiku-lead run on `main` stalled twice and recovered |
| Addendum: on `backlog` no arm is more than two hidden cases from `bare`; `cruise` costs at least twice `bare`; `cruise-v2` at most 1.5 times | All three held (52/52 everywhere; 2.4×; 1.4×) |

## What this benchmark cannot see

- **Tasks hard enough to fail.** Every arm was at the ceiling, so nothing here says what happens when the lead cannot hold the job: a large codebase, a long run that compacts, a request that needs a pause and a resume. Those are what the navigator, the state file, and the Stop hook exist for, and none was exercised.
- **Early stopping.** The plain prompt finished every task by itself. The Stop hook's value is in runs where the model would stop short, and there were none.
- **The reader's side.** A cruise run ends with the assumptions it made, flagged for veto, and a reviewer's findings. Whether that is worth 40% to 80% more depends on who reads it, not on a test suite.
- **Variance.** One or two runs per cell, one judge per task, one machine (Windows 11), one day, one Claude Code version.
- **Judge bias.** The rubric judge and cruise's reviewer are the same model. The Sonnet pairwise check agreed with it where they overlapped.

## Deviations from the plan

- The plan named three tasks. A fourth (`backlog`) and a cheaper-lead probe were added after every arm hit the ceiling, each with its expectations written first (`bench/results/ADDENDUM.md`).
- `cruise-v2` and `cruise-v3` are labels the plan did not have. The plan allowed for re-running a changed cruise and called it in-sample.
- Hidden suites were edited after the plan was committed: one `habits` case and one `notes` case were loosened after an independent fairness reading, and four `notes` ordering cases were given more items because the hasty solution passed one of them by chance one time in six. Every run was scored against the final suites. Four `backlog` assertions were loosened the same way before any `backlog` run.
- CLAUDE.md files and auto-memory were turned off by environment variable after a probe showed `--setting-sources project` alone still loaded the user's global CLAUDE.md.
- Sessions ran with `--permission-mode acceptEdits` and a tool allowlist, not with permissions bypassed.
- Autopilot got two runs on `notes` and one on each other task; the plan said one run per task starting with `notes`.
- Six runs (three `omc`, three Haiku-lead) were killed mid-flight when the shell that launched them was torn down. They were restarted from scratch and the partial transcripts are not counted. The plan allowed repeats only for failures before the first turn; these were failures of the harness, not of an arm.
- The pairwise judge compared `hint` with `cruise-v2`, not with `cruise` as the plan said (`bench/results/JUDGING.md` fixed that before judging). The rubric judges were given the starting project and allowed to run code. `backlog` was judged although the addendum did not promise it, and `cruise-v3` was judged only there.
- Three Haiku-lead runs on `duration` tested the harness before the benchmark and are not reported.

The 49 runs reported here cost $36.64. Smoke tests, probes, and the six killed runs add an estimated $3 (a killed session writes no cost record), against the $60 cap. The judges ran as subagents of the session that wrote this and are not in that figure.

## Running it again

In a session in this checkout, `/bench` plans a comparison, prices it, runs it, and reads the report; `bench/README.md` has the command behind it. A pass of `bare`, `hint`, and `cruise` over all four tasks costs about $7.50 with an Opus lead.
