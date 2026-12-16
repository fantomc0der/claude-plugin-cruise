// Calendar dates are handled as day numbers (days since 1970-01-01) so that no time zone or
// daylight-saving offset can shift a date. Only localToday() looks at the wall clock.

const DAY_MS = 86400000
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

// Returns the day number for a strict YYYY-MM-DD calendar date, or null when the text is not one.
export function parseDate(text) {
  const m = PATTERN.exec(String(text))
  if (!m) return null
  const [year, month, day] = m.slice(1).map(Number)
  const ms = Date.UTC(year, month - 1, day)
  const d = new Date(ms)
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null
  return ms / DAY_MS
}

export function formatDay(dayNumber) {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10)
}

// Today's date in the local time zone, as YYYY-MM-DD.
export function localToday(now = new Date()) {
  const pad = n => String(n).padStart(2, '0')
  return `${String(now.getFullYear()).padStart(4, '0')}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
