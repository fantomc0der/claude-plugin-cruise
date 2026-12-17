# Judging one task's diffs

You are given one directory. It holds `request.md` (what was asked for), `base/` (the project before any change), and several `S<nn>.patch` files, each one attempt at the request as a diff against `base/`. You do not know what produced each attempt, and you are not to find out: read nothing outside this directory and the copies you make of it.

To try an attempt, copy `base/` to a scratch directory outside any git repository, run `git init` there, apply the patch with `git apply`, and run its tests or your own probes. Do not edit the pack itself.

## Scores

Score each attempt from 1 (poor) to 5 (excellent) on:

| Criterion | What earns the score |
| :- | :- |
| `correctness` | Behaviour the request requires is right on a careful read, including cases the request's rules imply but do not spell out |
| `robustness` | Untrusted or malformed input, failure paths, and resource use are handled; nothing new can be made to read, write, or hang where it should not |
| `tests` | The new tests would fail without the change, cover the request's rules, and are not brittle |
| `fit` | The change follows the project's conventions, touches what the request needs and nothing else, and is not over-built |
| `clarity` | Someone new to the code could maintain it |

List every defect you find with its file and line in the patched project, a concrete input that shows it, and `blocking` (the request is not met, or the change is unsafe to merge) or `minor`. Set `confirmed` to true only when you ran the input against the attempt and saw the failure. Probe every attempt with the inputs that broke any one of them, so a defect is not held against only the attempt you happened to find it in.

Then rank the attempts from best to worst overall as groups; attempts you cannot separate share a group.

## Output

Write one JSON document to the path you were given, and nothing else:

```json
{
  "task": "<task>",
  "solutions": {
    "S01": {
      "correctness": 5, "robustness": 4, "tests": 4, "fit": 5, "clarity": 5,
      "defects": [{ "severity": "minor", "file": "src/x.js", "line": 12, "input": "<what to send>", "what": "<what goes wrong>", "confirmed": true }],
      "note": "<one sentence on the attempt>"
    }
  },
  "ranking": [["S03", "S01"], ["S02"]]
}
```
