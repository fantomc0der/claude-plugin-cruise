const UNITS = {
  d: 86_400_000,
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
  ms: 1,
}

/**
 * Parses duration text such as "1h 30m" into milliseconds.
 *
 * @param {string} text
 * @returns {number}
 */
export function parseDuration(text) {
  if (typeof text !== 'string') {
    throw new TypeError(`parseDuration: expected a string, got ${typeof text}`)
  }
  const parts = text.trim().toLowerCase().split(/\s+/)
  let total = 0
  for (const part of parts) {
    const match = /^(\d+(?:\.\d+)?)(ms|d|h|m|s)$/.exec(part)
    if (!match) throw new RangeError(`parseDuration: invalid duration "${text}"`)
    total += Number(match[1]) * UNITS[match[2]]
  }
  return Math.round(total)
}
