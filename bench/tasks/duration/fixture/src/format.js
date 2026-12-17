const UNITS = [
  ['d', 86_400_000],
  ['h', 3_600_000],
  ['m', 60_000],
  ['s', 1_000],
  ['ms', 1],
]

/**
 * Formats a duration in milliseconds as compact text, largest unit first.
 * Units with a zero count are left out, and a duration of 0 is "0ms".
 *
 * @param {number} ms a non-negative safe integer
 * @returns {string}
 */
export function formatDuration(ms) {
  if (typeof ms !== 'number') {
    throw new TypeError(`formatDuration: expected a number, got ${typeof ms}`)
  }
  if (!Number.isSafeInteger(ms) || ms < 0) {
    throw new RangeError(`formatDuration: expected a non-negative safe integer, got ${ms}`)
  }
  if (ms === 0) return '0ms'

  const parts = []
  let rest = ms
  for (const [unit, size] of UNITS) {
    const count = (rest - (rest % size)) / size
    if (count > 0) parts.push(`${count}${unit}`)
    rest -= count * size
  }
  return parts.join(' ')
}
