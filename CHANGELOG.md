# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-17

### Added

- Repository scaffold: plugin and marketplace manifests, CI, release workflow, Dependabot, contributor instructions.
- `bin/cruise`, a zero-dependency Node CLI that owns the run state in `.cruise/run.json`: start, status, phase transitions with guards, plan import from the plan file's task checklist, task status with the checkbox mirrored into the plan, verify and review records with cycle limits and repeated-error detection that pause the run, pause, resume, stop, and a log.
- The `cruise` skill (`/cruise:cruise`): the lead's playbook for a run in about seventy lines, with an inline mode for small requests, and three agents under 25 lines each: `cruise:navigator` (Opus, writes the plan), `cruise:builder` (Sonnet, one task at a time), `cruise:reviewer` (Opus, one combined pass rated blocking or minor).
- The mod (`hooks/register.tsx`): a status line under the prompt that follows the run (phase, tasks, verify and review counters), a toast on each transition, the `/helm` command (`status`, `pane`, `pause`, `resume`, `stop`, `log`) that runs at once without a model turn, and a pane that lists the tasks with resume and stop buttons. Inert when the project has no run or the run belongs to another session.
- Settings hooks routed through the CLI: a Stop hook that keeps an active run going with a three-line nudge and parks a run that makes no progress as stalled, a UserPromptSubmit hook that tells the model how a message relates to the run, and a SessionStart hook that points a fresh session at an unfinished run.

### Changed

- The lead plans and builds by default. `cruise:navigator` is for a codebase the lead cannot read in a few calls, and `cruise:builder` for three or more independent tasks or one that writes several hundred lines; tasks marked hard stay with the lead instead of going to an Opus builder. On the benchmark's multi-file task this cut a run from about $1.73 to about $0.80 with every hidden test still passing (`docs/benchmark.md`).
- Each task in the plan the lead writes carries a `done when:` line naming the tests that prove it, as the navigator's plans already did.
- `cruise:builder` and `cruise:reviewer` list the tools they use, which takes about 13k tokens of unused tool schemas out of every spawn's prompt.
- `cruise start` reads the request from stdin when no task argument is given, so the skill passes it verbatim through a heredoc, and the reviewer checks the work against that request as well as the plan.
- CLI transitions no longer print the request back after every call; `cruise status` and `cruise resume` still do.

### Fixed

- The Stop hook no longer nudges a lead that is waiting for a background subagent. Claude Code runs subagents in the background unless the model asks otherwise, so the hook nudged three times in a few seconds, the lead duplicated the subagent's work, and the run was parked as stalled while the subagent was still working.
- The prompt hook no longer comments on a background task's completion notice as if the user had sent a message.

[Unreleased]: https://github.com/fantomc0der/claude-plugin-cruise/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/fantomc0der/claude-plugin-cruise/releases/tag/v0.1.0
