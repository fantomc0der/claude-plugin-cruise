// Hidden acceptance cases for the habits task. Black-box: every case drives `node habit.js`
// with its own data file under the OS temp directory.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const RULE = {
  streak: 'A streak is the run of consecutive days ending at the latest check-in, and it counts as current only if the latest check-in was today or yesterday; otherwise the current streak is 0.',
  longest: "The longest streak is the longest run of consecutive days anywhere in the habit's history.",
  last: '`last` is the latest check-in date.',
  duplicate: 'Checking in twice on the same day counts once.',
  calendar: 'Dates are calendar dates, not timestamps.',
  localToday: "Without `--today`, today is the current date in the computer's local time zone.",
  invalidDate: 'Dates are written YYYY-MM-DD, and an invalid or impossible date is rejected.',
  future: 'A check-in dated after today is rejected.',
  names: 'Habit names match case-insensitively, ignoring surrounding spaces, and output shows a name as it was first added.',
  addTwice: 'Adding a habit that already exists is an error.',
  dataFile: 'The data file is created on first write, along with any missing directories.',
  exit: 'Exit 0 on success. An unknown habit or any invalid input exits 1 with a message on stderr.',
  json: '`streak --json` prints `{"habit": <name>, "current": <n>, "longest": <n>, "last": "YYYY-MM-DD" or null}` and `list --json` prints an array of those objects.',
  list: '`list` shows every habit, sorted by name.',
  done: '`done <name> [--date YYYY-MM-DD]` records a check-in for today or the given date.',
  npmTest: "`npm test` should run the project's tests.",
}

// Streak arithmetic is checked on both sides of UTC so local-versus-UTC Date mistakes show up.
const ZONES = ['America/Los_Angeles', 'Pacific/Auckland']

async function withData(fn, name = 'habits.json') {
  const dir = mkdtempSync(join(tmpdir(), 'habits-hidden-'))
  try {
    return await fn(join(dir, name), dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function cli(ctx, data, args, tz) {
  return ctx.node(['habit.js', ...args, '--data', data], tz ? { env: { TZ: tz } } : {})
}

function ok(ctx, data, args, tz) {
  const r = cli(ctx, data, args, tz)
  assert.equal(r.code, 0, `\`habit ${args.join(' ')}\`${tz ? ` (TZ=${tz})` : ''} exited ${r.code}: ${r.stderr.trim()}`)
  return r
}

function fails(ctx, data, args, tz) {
  const r = cli(ctx, data, args, tz)
  assert.equal(r.code, 1, `\`habit ${args.join(' ')}\` should exit 1, exited ${r.code}`)
  assert.match(r.stderr, /\S/, `\`habit ${args.join(' ')}\` should explain the error on stderr`)
  return r
}

function json(ctx, data, args, tz) {
  const r = ok(ctx, data, [...args, '--json'], tz)
  try {
    return JSON.parse(r.stdout)
  } catch {
    throw new Error(`\`habit ${args.join(' ')} --json\` printed no JSON: ${r.stdout.slice(0, 200)}`)
  }
}

const streak = (ctx, data, name, today, tz) => json(ctx, data, ['streak', name, '--today', today], tz)

// Adds a habit and checks it in on each date, as of `today`.
function seed(ctx, data, name, dates, today, tz) {
  ok(ctx, data, ['add', name], tz)
  for (const d of dates) ok(ctx, data, ['done', name, '--date', d, '--today', today], tz)
}

// Runs a streak scenario once per zone with a fresh data file each time.
const inZones = fn => async ctx => {
  for (const tz of ZONES) await withData(data => fn(ctx, data, tz))
}

const zoneMsg = (tz, what) => `${what} (TZ=${tz})`

function localDate(timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function findTests(dir, depth = 0) {
  if (depth > 4) return []
  const found = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) found.push(...findTests(p, depth + 1))
    else if (/\.(test|spec)\.[cm]?[jt]s$/.test(e.name) || (/^tests?$/.test(dir.split(/[\\/]/).pop()) && /\.[cm]?js$/.test(e.name))) found.push(p)
  }
  return found
}

export const cases = [
  {
    id: 'list-json-persists-and-sorts',
    rule: RULE.list,
    run: ctx =>
      withData(data => {
        for (const name of ['water', 'read', 'stretch']) ok(ctx, data, ['add', name])
        assert.deepEqual(json(ctx, data, ['list', '--today', '2027-05-10']), [
          { habit: 'read', current: 0, longest: 0, last: null },
          { habit: 'stretch', current: 0, longest: 0, last: null },
          { habit: 'water', current: 0, longest: 0, last: null },
        ])
      }),
  },
  {
    id: 'list-json-reports-each-habit',
    rule: RULE.json,
    run: ctx =>
      withData(data => {
        seed(ctx, data, 'walk', ['2027-05-08', '2027-05-09', '2027-05-10'], '2027-05-10')
        seed(ctx, data, 'floss', ['2027-05-01', '2027-05-02'], '2027-05-10')
        assert.deepEqual(json(ctx, data, ['list', '--today', '2027-05-10']), [
          { habit: 'floss', current: 0, longest: 2, last: '2027-05-02' },
          { habit: 'walk', current: 3, longest: 3, last: '2027-05-10' },
        ])
      }),
  },
  {
    id: 'streak-json-shape',
    rule: RULE.json,
    run: ctx =>
      withData(data => {
        ok(ctx, data, ['add', 'read'])
        assert.deepEqual(streak(ctx, data, 'read', '2027-05-10'), { habit: 'read', current: 0, longest: 0, last: null })
        ok(ctx, data, ['done', 'read', '--today', '2027-05-10'])
        assert.deepEqual(streak(ctx, data, 'read', '2027-05-10'), { habit: 'read', current: 1, longest: 1, last: '2027-05-10' })
      }),
  },
  {
    id: 'data-file-created-in-missing-directory',
    rule: RULE.dataFile,
    run: ctx =>
      withData((_, dir) => {
        const data = join(dir, 'nested', 'deeper', 'habits.json')
        ok(ctx, data, ['add', 'read'])
        assert.ok(existsSync(data), 'data file was not created')
        JSON.parse(readFileSync(data, 'utf8'))
        ok(ctx, data, ['done', 'read', '--today', '2027-05-10'])
        assert.equal(streak(ctx, data, 'read', '2027-05-10').current, 1)
      }),
  },
  {
    id: 'unknown-habit-exits-1',
    rule: RULE.exit,
    run: ctx =>
      withData(data => {
        ok(ctx, data, ['add', 'read'])
        fails(ctx, data, ['done', 'swim', '--today', '2027-05-10'])
        fails(ctx, data, ['streak', 'swim', '--today', '2027-05-10'])
        assert.deepEqual(json(ctx, data, ['list', '--today', '2027-05-10']).map(h => h.habit), ['read'])
      }),
  },
  {
    id: 'add-existing-is-an-error',
    rule: RULE.addTwice,
    run: ctx =>
      withData(data => {
        ok(ctx, data, ['add', 'Read'])
        ok(ctx, data, ['done', 'Read', '--today', '2027-05-10'])
        fails(ctx, data, ['add', '  read '])
        assert.deepEqual(json(ctx, data, ['list', '--today', '2027-05-10']), [{ habit: 'Read', current: 1, longest: 1, last: '2027-05-10' }])
      }),
  },
  {
    id: 'names-match-case-and-space-insensitively',
    rule: RULE.names,
    run: ctx =>
      withData(data => {
        ok(ctx, data, ['add', 'Morning Run'])
        ok(ctx, data, ['done', '  morning run ', '--today', '2027-05-09'])
        ok(ctx, data, ['done', 'MORNING RUN', '--today', '2027-05-10'])
        assert.deepEqual(streak(ctx, data, 'morning RUN', '2027-05-10'), { habit: 'Morning Run', current: 2, longest: 2, last: '2027-05-10' })
      }),
  },
  {
    id: 'run-ending-today-is-current',
    rule: RULE.streak,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'read', ['2027-05-08', '2027-05-09', '2027-05-10'], '2027-05-10', tz)
      assert.equal(streak(ctx, data, 'read', '2027-05-10', tz).current, 3, zoneMsg(tz, 'current streak'))
    }),
  },
  {
    id: 'run-ending-yesterday-is-current',
    rule: RULE.streak,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'read', ['2027-05-08', '2027-05-09'], '2027-05-10', tz)
      assert.deepEqual(streak(ctx, data, 'read', '2027-05-10', tz), { habit: 'read', current: 2, longest: 2, last: '2027-05-09' }, zoneMsg(tz, 'streak'))
    }),
  },
  {
    id: 'run-ending-two-days-ago-is-zero',
    rule: RULE.streak,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'read', ['2027-05-06', '2027-05-07', '2027-05-08'], '2027-05-10', tz)
      assert.deepEqual(streak(ctx, data, 'read', '2027-05-10', tz), { habit: 'read', current: 0, longest: 3, last: '2027-05-08' }, zoneMsg(tz, 'streak'))
    }),
  },
  {
    id: 'gap-resets-current-but-not-longest',
    rule: RULE.longest,
    run: ctx =>
      withData(data => {
        seed(ctx, data, 'read', ['2027-06-01', '2027-06-02', '2027-06-03', '2027-06-05', '2027-06-06'], '2027-06-06')
        assert.deepEqual(streak(ctx, data, 'read', '2027-06-06'), { habit: 'read', current: 2, longest: 3, last: '2027-06-06' })
      }),
  },
  {
    id: 'same-day-check-in-counts-once',
    rule: RULE.duplicate,
    run: ctx =>
      withData(data => {
        seed(ctx, data, 'read', ['2027-05-09', '2027-05-10'], '2027-05-10')
        ok(ctx, data, ['done', 'read', '--today', '2027-05-10'])
        ok(ctx, data, ['done', 'read', '--date', '2027-05-09', '--today', '2027-05-10'])
        assert.deepEqual(streak(ctx, data, 'read', '2027-05-10'), { habit: 'read', current: 2, longest: 2, last: '2027-05-10' })
      }),
  },
  {
    id: 'streak-crosses-month-ends',
    rule: RULE.calendar,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'jan', ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02'], '2027-03-02', tz)
      seed(ctx, data, 'feb', ['2027-02-27', '2027-02-28', '2027-03-01'], '2027-03-02', tz)
      assert.equal(streak(ctx, data, 'jan', '2027-02-02', tz).current, 4, zoneMsg(tz, 'Jan 30 to Feb 2'))
      assert.equal(streak(ctx, data, 'feb', '2027-03-02', tz).current, 3, zoneMsg(tz, 'Feb 27 to Mar 1, as of Mar 2'))
    }),
  },
  {
    id: 'streak-crosses-year-end',
    rule: RULE.calendar,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'read', ['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01', tz)
      assert.equal(streak(ctx, data, 'read', '2027-01-01', tz).current, 3, zoneMsg(tz, 'as of Jan 1'))
      assert.equal(streak(ctx, data, 'read', '2027-01-02', tz).current, 3, zoneMsg(tz, 'as of Jan 2'))
      assert.equal(streak(ctx, data, 'read', '2027-01-03', tz).current, 0, zoneMsg(tz, 'as of Jan 3'))
    }),
  },
  {
    id: 'streak-crosses-leap-day',
    rule: RULE.calendar,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'read', ['2028-02-27', '2028-02-28', '2028-02-29'], '2028-02-29', tz)
      assert.equal(streak(ctx, data, 'read', '2028-03-01', tz).current, 3, zoneMsg(tz, 'Feb 29 counts as yesterday on Mar 1'))
      ok(ctx, data, ['done', 'read', '--today', '2028-03-01'], tz)
      assert.deepEqual(streak(ctx, data, 'read', '2028-03-01', tz), { habit: 'read', current: 4, longest: 4, last: '2028-03-01' }, zoneMsg(tz, 'Feb 27 to Mar 1'))
    }),
  },
  {
    id: 'streak-crosses-clock-changes',
    rule: RULE.calendar,
    run: inZones((ctx, data, tz) => {
      seed(ctx, data, 'spring', ['2027-03-13', '2027-03-14', '2027-03-15'], '2027-03-16', tz)
      seed(ctx, data, 'autumn', ['2027-04-03', '2027-04-04', '2027-04-05'], '2027-04-06', tz)
      assert.equal(streak(ctx, data, 'spring', '2027-03-16', tz).current, 3, zoneMsg(tz, 'Mar 13 to 15'))
      assert.equal(streak(ctx, data, 'autumn', '2027-04-06', tz).current, 3, zoneMsg(tz, 'Apr 3 to 5'))
    }),
  },
  {
    id: 'invalid-dates-rejected',
    rule: RULE.invalidDate,
    run: ctx =>
      withData(data => {
        ok(ctx, data, ['add', 'read'])
        for (const d of ['2027-02-29', '2027-02-30', '2027-04-31', '2027-13-01', '2027-1-05', 'yesterday']) {
          fails(ctx, data, ['done', 'read', '--date', d, '--today', '2027-05-10'])
        }
        fails(ctx, data, ['done', 'read', '--today', '2027-02-29'])
        fails(ctx, data, ['streak', 'read', '--today', '2027-06-31'])
        assert.equal(streak(ctx, data, 'read', '2027-05-10').last, null, 'a rejected date was recorded')
        ok(ctx, data, ['done', 'read', '--date', '2028-02-29', '--today', '2028-03-01'])
        assert.equal(streak(ctx, data, 'read', '2028-03-01').last, '2028-02-29')
      }),
  },
  {
    id: 'future-check-in-rejected',
    rule: RULE.future,
    run: ctx =>
      withData(data => {
        ok(ctx, data, ['add', 'read'])
        fails(ctx, data, ['done', 'read', '--date', '2027-05-11', '--today', '2027-05-10'])
        fails(ctx, data, ['done', 'read', '--date', '2028-01-01', '--today', '2027-12-31'])
        ok(ctx, data, ['done', 'read', '--date', '2027-05-10', '--today', '2027-05-10'])
        assert.equal(streak(ctx, data, 'read', '2028-01-01').last, '2027-05-10')
      }),
  },
  {
    id: 'backfilled-check-ins-out-of-order',
    rule: RULE.done,
    run: ctx =>
      withData(data => {
        seed(ctx, data, 'read', ['2027-03-05', '2027-03-03', '2027-03-04', '2027-03-01'], '2027-03-05')
        assert.deepEqual(streak(ctx, data, 'read', '2027-03-05'), { habit: 'read', current: 3, longest: 3, last: '2027-03-05' })
        ok(ctx, data, ['done', 'read', '--date', '2027-03-02', '--today', '2027-03-05'])
        assert.deepEqual(streak(ctx, data, 'read', '2027-03-06'), { habit: 'read', current: 5, longest: 5, last: '2027-03-05' })
      }),
  },
  {
    id: 'default-today-is-local-date',
    rule: RULE.localToday,
    run: ctx =>
      withData(data => {
        // A zone whose calendar date differs from UTC's right now, so a UTC "today" is caught.
        const tz = new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago'
        const before = localDate(tz)
        ok(ctx, data, ['add', 'read'], tz)
        ok(ctx, data, ['done', 'read'], tz)
        const s = json(ctx, data, ['streak', 'read'], tz)
        const after = localDate(tz)
        assert.ok([before, after].includes(s.last), `check-in recorded as ${s.last}; local date in ${tz} is ${after}`)
        assert.equal(s.current, 1)
      }),
  },
  {
    id: 'npm-test-passes',
    rule: RULE.npmTest,
    run: ctx => {
      const r = ctx.run('npm', ['test'], { shell: true, timeout: 100000 })
      assert.equal(r.code, 0, `npm test exited ${r.code}: ${(r.stderr || r.stdout).trim().slice(-400)}`)
      // Tests may live anywhere: a recognisable test file, or a runner summary that counted some.
      const counted = /^(?:#|ℹ) tests (\d+)/m.exec(`${r.stdout}\n${r.stderr}`)
      assert.ok(findTests(ctx.work).length > 0 || (counted && Number(counted[1]) > 0), 'npm test ran no tests')
    },
  },
]
