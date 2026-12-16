import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, parseDuration } from '../src/index.js'

test('parses durations', () => {
  assert.equal(parseDuration('1h 30m'), 5_400_000)
  assert.equal(parseDuration('10ms'), 10)
  assert.equal(parseDuration('1.5h'), 5_400_000)
})

test('throws on bad input', () => {
  assert.throws(() => parseDuration(42), TypeError)
  assert.throws(() => parseDuration(''), RangeError)
  assert.throws(() => parseDuration('5 parsecs'), RangeError)
})

test('round-trips formatDuration', () => {
  assert.equal(parseDuration(formatDuration(90_061_001)), 90_061_001)
})
