# Addendum to the plan, written before the `backlog` runs

This file was committed after the three planned tasks had been run and before any run of the fourth task. It records why a fourth task was added and what is expected of it.

## Why

Every arm passed every hidden case on all three planned tasks, in both repetitions, and so did a bare Haiku lead on the hardest of them. The suites are not trivial (the hasty reference solutions miss 4 to 14 cases each), but the tasks are small enough that the model reads everything and gets it right in three to five turns. A comparison of quality needs a task where something can go wrong.

The optimized cruise (`cruise-v2`) was also shaped by the three planned tasks, so its measured saving there is in-sample. It needs a task it has not seen.

## The task

`backlog` is larger, not trickier: a ticket of 20 small, independent requirements for the same notes service (paging, soft delete, versions, history, tags, CSV export, HEAD, CLI commands, docs), with 52 hidden cases. What can go wrong is a dropped requirement, a missed interaction between two requirements, or a regression. It is also the first task where a plan has enough independent work for cruise to consider handing tasks to builders. It passed the same gate and the same independent fairness reading as the others before any run.

## Arms and repetitions

`bare`, `hint`, `cruise` (as on `main`), `cruise-v2`, and `omc`, one run each, with the same Opus lead and caps as before. If the budget allows, `bare` and `cruise-v2` get a second run. One run per arm is an exploration, and is reported as one.

## Expectations

1. No arm scores more than two hidden cases above or below `bare`. The model is good, and twenty small items are still small items.
2. `cruise` as on `main` costs at least twice what `bare` does.
3. `cruise-v2` costs at most 1.5 times what `bare` does, and less than `cruise`.

A gap of three or more hidden cases between two arms would be worth a second run of both before anything is said about it.

# Second addendum, written before the `cruise-v3` runs

The blind judge ranked both `notes` runs of cruise as on `main` at the top and both `cruise-v2` runs at the bottom, and one `cruise-v2` run shipped a defect on a hostile input that its reviewer did not report (`docs/benchmark.md`). The navigator's plans on `main` list, per task, the tests that prove it, hostile inputs included; the plan the lead writes in `cruise-v2` has task titles only. `cruise-v3` is `cruise-v2` plus one clause in the skill: each task in the lead's plan carries a `done when:` line naming the tests that prove it, with the edge and hostile inputs.

It runs twice on `notes` and `habits` and once on `backlog`. Two runs cannot show that the clause helps: the hidden suites are at the ceiling and the judge's scores move by a point between runs of one arm. The runs check only that it does no harm:

1. Every hidden suite still passes in full.
2. `cruise-v3` costs at most 15% more than `cruise-v2` on each task.

If either fails, the clause is not shipped. If both hold, it ships as a guard whose benefit is not measured.
