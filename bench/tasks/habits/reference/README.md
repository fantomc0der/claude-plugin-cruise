# habits

A small command-line tracker for daily habits and their streaks. Node 22, no dependencies.

```
node habit.js add "Morning run"
node habit.js done "morning run"                 # check in for today
node habit.js done "morning run" --date 2027-05-08
node habit.js streak "morning run" --json
node habit.js list
```

Options, accepted anywhere: `--data <file>` (default `./habits.json`, created with its directory on first write), `--today YYYY-MM-DD` (pretend it is that day), `--json`.

`streak --json` prints `{"habit", "current", "longest", "last"}`; `list --json` prints an array of those, sorted by name.

A streak is the run of consecutive days ending at the latest check-in. It is current only when that check-in was today or yesterday; otherwise the current streak is 0. Duplicate check-ins on one day count once, dates must be real YYYY-MM-DD calendar dates, and check-ins after today are refused. Names match case-insensitively, ignoring surrounding spaces.

Errors (unknown habit, bad date, bad arguments) exit 1 with a message on stderr.

Run the tests with `npm test`.
