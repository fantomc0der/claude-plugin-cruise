import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration } from '../src/index.js'

test('formats a duration largest unit first', () => {
  assert.equal(formatDuration(5_400_000), '1h 30m')
  assert.equal(formatDuration(90_061_001), '1d 1h 1m 1s 1ms')
})

test('leaves out units with a zero count', () => {
  assert.equal(formatDuration(86_400_005), '1d 5ms')
  assert.equal(formatDuration(999), '999ms')
})

test('formats zero as 0ms', () => {
  assert.equal(formatDuration(0), '0ms')
})

test('throws TypeError for a non-number', () => {
  assert.throws(() => formatDuration('5400000'), TypeError)
  assert.throws(() => formatDuration(undefined), TypeError)
})

test('throws RangeError for a negative, fractional or unsafe number', () => {
  assert.throws(() => formatDuration(-1), RangeError)
  assert.throws(() => formatDuration(1.5), RangeError)
  assert.throws(() => formatDuration(Number.MAX_SAFE_INTEGER + 1), RangeError)
  assert.throws(() => formatDuration(NaN), RangeError)
})
