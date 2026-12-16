import { parseArgs } from 'node:util'
import { localToday, parseDate } from './dates.js'
import { findHabit, keyOf, load, save } from './store.js'
import { summarize } from './streaks.js'

class UsageError extends Error {}

const USAGE = 'usage: node habit.js <add|done|streak|list> [name] [--date YYYY-MM-DD] [--today YYYY-MM-DD] [--data file] [--json]'

function checkDate(text, option) {
  if (parseDate(text) === null) throw new UsageError(`${option} must be a real date written YYYY-MM-DD, got "${text}"`)
  return text
}

function needName(name, command) {
  if (name === undefined || keyOf(name) === '') throw new UsageError(`${command} needs a habit name`)
  return name
}

function mustFind(data, name) {
  const habit = findHabit(data, name)
  if (!habit) throw new UsageError(`unknown habit "${name.trim()}"`)
  return habit
}

function describe(s) {
  const last = s.last ? `, last ${s.last}` : ', no check-ins yet'
  return `${s.habit}: current streak ${s.current}, longest ${s.longest}${last}`
}

// Runs one command. Returns the exit code; writes through `out` and `err`.
export function main(argv, { out = s => process.stdout.write(s), err = s => process.stderr.write(s), now = new Date() } = {}) {
  try {
    let parsed
    try {
      parsed = parseArgs({
        args: argv,
        allowPositionals: true,
        strict: true,
        options: {
          data: { type: 'string' },
          today: { type: 'string' },
          date: { type: 'string' },
          json: { type: 'boolean' },
        },
      })
    } catch (e) {
      throw new UsageError(e.message)
    }
    const { values, positionals } = parsed
    const [command, name, ...extra] = positionals
    if (extra.length > 0) throw new UsageError(`unexpected arguments: ${extra.join(' ')} (quote a name with spaces)`)
    const file = values.data ?? 'habits.json'
    const today = values.today === undefined ? localToday(now) : checkDate(values.today, '--today')
    if (values.date !== undefined && command !== 'done') throw new UsageError('--date only applies to done')

    switch (command) {
      case 'add': {
        needName(name, 'add')
        const data = load(file)
        if (findHabit(data, name)) throw new UsageError(`habit "${name.trim()}" already exists`)
        data.habits.push({ name: name.trim(), checkins: [] })
        save(file, data)
        out(values.json ? JSON.stringify(summarize(name.trim(), [], today)) + '\n' : `Added "${name.trim()}".\n`)
        return 0
      }
      case 'done': {
        needName(name, 'done')
        const date = values.date === undefined ? today : checkDate(values.date, '--date')
        if (date > today) throw new UsageError(`cannot check in on ${date}, which is after today (${today})`)
        const data = load(file)
        const habit = mustFind(data, name)
        const already = habit.checkins.includes(date)
        if (!already) {
          habit.checkins.push(date)
          habit.checkins.sort()
          save(file, data)
        }
        const summary = summarize(habit.name, habit.checkins, today)
        out(values.json ? JSON.stringify(summary) + '\n' : `${already ? 'Already checked in' : 'Checked in'} "${habit.name}" on ${date}. ${describe(summary)}\n`)
        return 0
      }
      case 'streak': {
        needName(name, 'streak')
        const habit = mustFind(load(file), name)
        const summary = summarize(habit.name, habit.checkins, today)
        out(values.json ? JSON.stringify(summary) + '\n' : describe(summary) + '\n')
        return 0
      }
      case 'list': {
        if (name !== undefined) throw new UsageError('list takes no name')
        const rows = load(file)
          .habits.map(h => summarize(h.name, h.checkins, today))
          .sort((a, b) => {
            const ka = keyOf(a.habit)
            const kb = keyOf(b.habit)
            return ka < kb ? -1 : ka > kb ? 1 : 0
          })
        if (values.json) out(JSON.stringify(rows) + '\n')
        else out(rows.length ? rows.map(describe).join('\n') + '\n' : 'No habits yet.\n')
        return 0
      }
      case undefined:
        throw new UsageError(USAGE)
      default:
        throw new UsageError(`unknown command "${command}"\n${USAGE}`)
    }
  } catch (e) {
    err(`habit: ${e instanceof UsageError ? e.message : e instanceof Error ? e.message : String(e)}\n`)
    return 1
  }
}
