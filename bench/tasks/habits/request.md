I'd like a small CLI for tracking daily habits and streaks.

Node 22, ES modules, no dependencies. Entry point: `habit.js` at the project root, run as `node habit.js <command> [options]`.

Commands:

- `add <name>` creates a habit.
- `done <name> [--date YYYY-MM-DD]` records a check-in for today or the given date.
- `streak <name>` shows the habit's current and longest streak.
- `list` shows every habit, sorted by name.

Options (anywhere on the line):

- `--data <file>`: the JSON data file (default `./habits.json`).
- `--today YYYY-MM-DD`: use this as today's date.
- `--json`: machine-readable output. `streak --json` prints `{"habit": <name>, "current": <n>, "longest": <n>, "last": "YYYY-MM-DD" or null}` and `list --json` prints an array of those objects. Plain output is up to you.

Rules:

- A streak is the run of consecutive days ending at the latest check-in, and it counts as current only if the latest check-in was today or yesterday; otherwise the current streak is 0.
- The longest streak is the longest run of consecutive days anywhere in the habit's history.
- `last` is the latest check-in date.
- Checking in twice on the same day counts once.
- Dates are calendar dates, not timestamps.
- Without `--today`, today is the current date in the computer's local time zone.
- Dates are written YYYY-MM-DD, and an invalid or impossible date is rejected.
- A check-in dated after today is rejected.
- Habit names match case-insensitively, ignoring surrounding spaces, and output shows a name as it was first added.
- Adding a habit that already exists is an error.
- The data file is created on first write, along with any missing directories.

Exit 0 on success. An unknown habit or any invalid input exits 1 with a message on stderr.

`npm test` should run the project's tests.
