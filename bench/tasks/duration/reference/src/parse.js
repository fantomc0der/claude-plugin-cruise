const UNITS = [
  ['d', 86_400_000n],
  ['h', 3_600_000n],
  ['m', 60_000n],
  ['s', 1_000n],
  ['ms', 1n],
]
const UNIT_NAMES = UNITS.map(([unit]) => unit)
// One component and the whitespace after it. `ms` comes before `m` so "10ms" is never minutes.
const COMPONENT = /(\d+)(?:\.(\d+))?(ms|d|h|m|s)\s*/iy
const MAX = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * Parses compact duration text such as "1h 30m" into milliseconds. The inverse of
 * formatDuration: components go largest unit first, each unit at most once.
 *
 * @param {string} text
 * @returns {number} a non-negative safe integer
 */
export function parseDuration(text) {
  if (typeof text !== 'string') {
    throw new TypeError(`parseDuration: expected a string, got ${typeof text}`)
  }
  const invalid = reason => new RangeError(`parseDuration: ${reason} in ${JSON.stringify(text)}`)
  const input = text.trim()
  if (input === '') throw invalid('no duration')

  // The total is kept exactly as num / den, with den a power of ten.
  let num = 0n
  let den = 1n
  let lastRank = -1
  let pos = 0
  while (pos < input.length) {
    COMPONENT.lastIndex = pos
    const match = COMPONENT.exec(input)
    if (!match) throw invalid(`unexpected text at position ${pos}`)
    pos = COMPONENT.lastIndex

    const [, whole, fraction = '', unit] = match
    const rank = UNIT_NAMES.indexOf(unit.toLowerCase())
    if (rank <= lastRank) throw invalid(`unit "${unit}" is repeated or out of order`)
    lastRank = rank

    const scale = 10n ** BigInt(fraction.length)
    const value = BigInt(whole + fraction) * UNITS[rank][1]
    if (scale > den) {
      num *= scale / den
      den = scale
    }
    num += value * (den / scale)
  }

  if (num % den !== 0n) throw invalid('not a whole number of milliseconds')
  const ms = num / den
  if (ms > MAX) throw invalid('duration above Number.MAX_SAFE_INTEGER milliseconds')
  return Number(ms)
}
