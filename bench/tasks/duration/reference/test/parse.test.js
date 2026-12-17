import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, parseDuration } from '../src/index.js'

test('parses single and compound durations', () => {
  assert.equal(parseDuration('45s'), 45_000)
  assert.equal(parseDuration('1h 30m'), 5_400_000)
  assert.equal(parseDuration('1d 1h 1m 1s 1ms'), 90_061_001)
})

test('tells milliseconds from minutes', () => {
  assert.equal(parseDuration('10ms'), 10)
  assert.equal(parseDuration('10m'), 600_000)
})

test('ignores case and whitespace between components', () => {
  assert.equal(parseDuration('1H30M'), 5_400_000)
  assert.equal(parseDuration('  1h \t 30m  '), 5_400_000)
})

test('accepts fractions that come to whole milliseconds', () => {
  assert.equal(parseDuration('1.5h'), 5_400_000)
  assert.equal(parseDuration('1.001s'), 1_001)
  assert.throws(() => parseDuration('1.5ms'), RangeError)
})

test('throws TypeError for a non-string', () => {
  assert.throws(() => parseDuration(5_400_000), TypeError)
  assert.throws(() => parseDuration(undefined), TypeError)
})

test('throws RangeError for text that is not a duration', () => {
  for (const text of ['', '   ', '90', '5 m', '5min', '1h30mfoo', '-5m', '1e3ms', '30m 1h', '1h 1h']) {
    assert.throws(() => parseDuration(text), RangeError, text)
  }
})

test('throws RangeError above Number.MAX_SAFE_INTEGER', () => {
  assert.equal(parseDuration('9007199254740991ms'), Number.MAX_SAFE_INTEGER)
  assert.throws(() => parseDuration('9007199254740992ms'), RangeError)
})

test('round-trips formatDuration output', () => {
  for (const ms of [0, 1, 999, 5_400_000, 90_061_001, Number.MAX_SAFE_INTEGER]) {
    assert.equal(parseDuration(formatDuration(ms)), ms)
  }
})
