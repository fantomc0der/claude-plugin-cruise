# Blind judging, fixed before any judge ran

The hidden suites came out at the ceiling for every arm (see `docs/benchmark.md`), so the only quality signal left is a reader's judgement of the diffs. This file was committed before the first judge was started.

## What a judge sees

`node bench/judge-pack.mjs` copies each run's diff against the task's base commit to `<task>/<code>.patch` under a random code, next to the task's `request.md`. Orchestration files (`.cruise/`, `.omc/`, `.claude/`) are not in the diffs, the final reports are not shown, and the key that maps codes to runs is written outside the directory the judge is given. Runs judged: both repetitions of `bare`, `hint`, `cruise` and the optimized `cruise-v2`, plus the oh-my-claudecode run where there is one.

## Rubric

One Opus judge per task reads the request and every diff for that task, and scores each diff from 1 (poor) to 5 (excellent) on:

| Criterion | What earns the score |
| :- | :- |
| Correctness | Behaviour the request requires is right on a careful read, including cases the request's rules imply but do not spell out. Each defect found is listed with file and line and rated blocking or minor |
| Robustness | Untrusted or malformed input, failure paths, and resource use are handled; nothing new can be made to read, write, or hang where it should not |
| Tests | The new tests would fail without the change, cover the request's rules, and are not brittle |
| Fit | The change follows the project's conventions, touches what the request needs and nothing else, and is not over-built |
| Clarity | Someone new to the code could maintain it |

The judge also ranks the diffs for the task from best to worst overall, with ties allowed.

A second judge (Sonnet) compares `hint` against `cruise-v2` pairwise for each task and repetition, once in each order, and says which it would rather merge, or neither. This checks whether an Opus judge favours Opus-written code: cruise's review is by Opus either way, so the check is mostly about the judge.

## What counts as a finding

An arm is said to differ from another on a criterion only when it is at least one full point apart in the same direction in both repetitions on a task. A blocking defect is counted only when the judge gives file, line, and a concrete failing input, and I can reproduce it; reproduced defects are reported individually whatever the scores say. Everything else is reported as "no difference shown".
