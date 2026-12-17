import { formatDay, parseDate } from './dates.js'

// Summarizes a habit's check-ins (YYYY-MM-DD strings, any order, duplicates allowed) as seen on
// `today`: the current streak, the longest streak, and the latest check-in date.
export function summarize(name, checkins, today) {
  const days = [...new Set(checkins)].map(parseDate).filter(d => d !== null).sort((a, b) => a - b)
  if (days.length === 0) return { habit: name, current: 0, longest: 0, last: null }

  let longest = 1
  let run = 1
  for (let i = 1; i < days.length; i++) {
    run = days[i] - days[i - 1] === 1 ? run + 1 : 1
    if (run > longest) longest = run
  }

  const lastDay = days[days.length - 1]
  const gap = parseDate(today) - lastDay
  const current = gap === 0 || gap === 1 ? run : 0
  return { habit: name, current, longest, last: formatDay(lastDay) }
}
