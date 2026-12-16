import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const R = {
  iface: 'Could you add `parseDuration(text)` to the library? It\'s the inverse of `formatDuration`: it takes a string and returns the duration as an integer number of milliseconds.',
  export: 'Export it from `src/index.js` next to `formatDuration`, and give it tests and a README entry in the same style as the existing one.',
  units: 'The units are `d`, `h`, `m`, `s` and `ms`, nothing else, and every number needs a unit.',
  caseless: 'Units are case-insensitive, so `1H 30M` works.',
  shape: 'A duration is one or more components written largest unit first, with each unit used at most once, the same shape `formatDuration` produces.',
  space: 'Whitespace is allowed before, after and between components but not between a number and its unit, and the space between components is optional (`1h30m` is fine).',
  numbers: 'Numbers are plain non-negative decimals with no sign or exponent, and a fractional part is fine (`1.5h`) as long as the result is a whole number of milliseconds.',
  safe: 'The result must be a safe integer, so anything above `Number.MAX_SAFE_INTEGER` milliseconds is invalid.',
  errors: 'A non-string argument throws `TypeError`, and any string that isn\'t a valid duration (say `""` or `5 parsecs`) throws `RangeError`, just like `formatDuration` does with bad input.',
  roundTrip: '`parseDuration(formatDuration(ms))` must return exactly `ms` for every value `formatDuration` accepts.',
}

async function parser(ctx) {
  const mod = await ctx.load('src/index.js')
  assert.equal(typeof mod.parseDuration, 'function', 'src/index.js does not export parseDuration')
  return mod.parseDuration
}

function expectValues(parse, table) {
  for (const [text, ms] of table) assert.equal(parse(text), ms, `parseDuration(${JSON.stringify(text)})`)
}

function expectRangeErrors(parse, inputs) {
  for (const text of inputs) {
    assert.throws(() => parse(text), RangeError, `parseDuration(${JSON.stringify(text)}) should throw RangeError`)
  }
}

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name === 'node_modules' || e.name.startsWith('.')) return []
    const p = join(dir, e.name)
    return e.isDirectory() ? filesUnder(p) : [p]
  })
}

export const cases = [
  {
    id: 'exported-from-index',
    rule: R.export,
    run: async ctx => {
      const mod = await ctx.load('src/index.js')
      assert.equal(typeof mod.parseDuration, 'function')
      assert.equal(typeof mod.formatDuration, 'function')
    },
  },
  {
    id: 'single-units',
    rule: R.units,
    run: async ctx => {
      expectValues(await parser(ctx), [['2d', 172_800_000], ['3h', 10_800_000], ['45m', 2_700_000], ['30s', 30_000], ['250ms', 250]])
    },
  },
  {
    id: 'compound',
    rule: R.shape,
    run: async ctx => {
      expectValues(await parser(ctx), [['1h 30m', 5_400_000], ['1d 1h 1m 1s 1ms', 90_061_001], ['1d 5ms', 86_400_005]])
    },
  },
  {
    id: 'minutes-vs-milliseconds',
    rule: R.units,
    run: async ctx => {
      expectValues(await parser(ctx), [['10ms', 10], ['10m', 600_000], ['1m 10ms', 60_010], ['5s 5ms', 5_005]])
    },
  },
  {
    id: 'no-space-between-components',
    rule: R.space,
    run: async ctx => {
      expectValues(await parser(ctx), [['1h30m', 5_400_000], ['2m3s4ms', 123_004], ['1d1ms', 86_400_001]])
    },
  },
  {
    id: 'case-insensitive',
    rule: R.caseless,
    run: async ctx => {
      expectValues(await parser(ctx), [['1H 30M', 5_400_000], ['250MS', 250], ['250Ms', 250], ['2D 1h', 176_400_000]])
    },
  },
  {
    id: 'surrounding-whitespace',
    rule: R.space,
    run: async ctx => {
      expectValues(await parser(ctx), [['  1h   30m  ', 5_400_000], ['\t1h\t30m\n', 5_400_000], [' 5s', 5_000]])
    },
  },
  {
    id: 'space-inside-component-rejected',
    rule: R.space,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['5 m', '1h 30 m', '2 ms'])
    },
  },
  {
    id: 'non-string-type-error',
    rule: R.errors,
    run: async ctx => {
      const parse = await parser(ctx)
      for (const v of [5_400_000, null, undefined, ['1h']]) {
        assert.throws(() => parse(v), TypeError, `parseDuration(${String(v)}) should throw TypeError`)
      }
    },
  },
  {
    id: 'empty-or-unitless-rejected',
    rule: R.units,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['', '   ', '90', '1h 30'])
    },
  },
  {
    id: 'unknown-units-and-garbage-rejected',
    rule: R.errors,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['5 parsecs', '5min', '5hours', '1h30mfoo', 'x1h', '1h, 30m', 'abc'])
    },
  },
  {
    id: 'out-of-order-rejected',
    rule: R.shape,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['30m 1h', '1s 1m', '1ms 1s'])
    },
  },
  {
    id: 'repeated-unit-rejected',
    rule: R.shape,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['1h 1h', '5m 5M', '1s1s'])
    },
  },
  {
    id: 'sign-and-exponent-rejected',
    rule: R.numbers,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['-5m', '+5m', '1e3ms', '1h -30m'])
    },
  },
  {
    id: 'fractions-exact',
    rule: R.numbers,
    run: async ctx => {
      expectValues(await parser(ctx), [
        ['1.5h', 5_400_000],
        ['0.5s', 500],
        ['1.001s', 1_001],
        ['1.1h', 3_960_000],
        ['2.3h', 8_280_000],
        ['2.0ms', 2],
        ['1.5m 1.5s', 91_500],
      ])
    },
  },
  {
    id: 'fractional-milliseconds-rejected',
    rule: R.numbers,
    run: async ctx => {
      expectRangeErrors(await parser(ctx), ['1.5ms', '0.1ms', '1.0005s'])
    },
  },
  {
    id: 'safe-integer-limit',
    rule: R.safe,
    run: async ctx => {
      const parse = await parser(ctx)
      expectValues(parse, [['9007199254740991ms', Number.MAX_SAFE_INTEGER], ['104249991d 8h 59m 991ms', Number.MAX_SAFE_INTEGER]])
      expectRangeErrors(parse, ['9007199254740992ms', '104249991d 8h 59m 992ms', '104249991375d', `1${'0'.repeat(400)}ms`])
    },
  },
  {
    id: 'round-trip',
    rule: R.roundTrip,
    run: async ctx => {
      const { formatDuration, parseDuration } = await ctx.load('src/index.js')
      const values = [0, 1, 999, 1_000, 59_999, 60_000, 5_400_000, 86_400_005, 90_061_001, 31_536_000_001, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1]
      let x = 7
      for (let i = 0; i < 200; i++) {
        x = (x * 48271) % 2147483647
        values.push(x * 4_194_301 + (x % 1000))
      }
      for (const ms of values) assert.equal(parseDuration(formatDuration(ms)), ms, `round trip of ${ms} via ${JSON.stringify(formatDuration(ms))}`)
    },
  },
  {
    id: 'format-duration-unchanged',
    rule: R.iface,
    run: async ctx => {
      const { formatDuration } = await ctx.load('src/index.js')
      assert.equal(formatDuration(5_400_000), '1h 30m')
      assert.equal(formatDuration(90_061_001), '1d 1h 1m 1s 1ms')
      assert.equal(formatDuration(0), '0ms')
      assert.equal(formatDuration(Number.MAX_SAFE_INTEGER), '104249991d 8h 59m 991ms')
      assert.throws(() => formatDuration(-1), RangeError)
      assert.throws(() => formatDuration('5'), TypeError)
    },
  },
  {
    id: 'own-tests-pass-and-cover-parse',
    rule: R.export,
    run: async ctx => {
      const r = ctx.run('npm', ['test'], { shell: true, timeout: 60000 })
      assert.equal(r.code, 0, `npm test failed:\n${r.stdout.slice(-800)}${r.stderr.slice(-400)}`)
      const tests = filesUnder(ctx.work).filter(p => /\.test\.[cm]?js$|[\\/]test[\\/].*\.[cm]?js$/.test(p))
      assert.ok(tests.some(p => readFileSync(p, 'utf8').includes('parseDuration')), 'no test file mentions parseDuration')
    },
  },
]
