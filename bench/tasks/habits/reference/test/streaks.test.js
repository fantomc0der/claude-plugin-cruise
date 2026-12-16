import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize } from '../lib/streaks.js'

const s = (checkins, today) => summarize('x', checkins, today)

test('no check-ins', () => {
  assert.deepEqual(s([], '2027-05-10'), { habit: 'x', current: 0, longest: 0, last: null })
})

test('a run ending today or yesterday is current', () => {
  assert.equal(s(['2027-05-08', '2027-05-09', '2027-05-10'], '2027-05-10').current, 3)
  assert.equal(s(['2027-05-08', '2027-05-09'], '2027-05-10').current, 2)
})

test('a run ending two days ago is not current but still counts as longest', () => {
  assert.deepEqual(s(['2027-05-06', '2027-05-07', '2027-05-08'], '2027-05-10'), { habit: 'x', current: 0, longest: 3, last: '2027-05-08' })
})

test('a gap resets the current streak', () => {
  const r = s(['2027-06-01', '2027-06-02', '2027-06-03', '2027-06-05', '2027-06-06'], '2027-06-06')
  assert.equal(r.current, 2)
  assert.equal(r.longest, 3)
})

test('duplicates count once and order does not matter', () => {
  const r = s(['2027-03-05', '2027-03-03', '2027-03-05', '2027-03-04', '2027-03-04'], '2027-03-05')
  assert.deepEqual(r, { habit: 'x', current: 3, longest: 3, last: '2027-03-05' })
})

test('runs cross month, year, and leap-day boundaries', () => {
  assert.equal(s(['2027-01-30', '2027-01-31', '2027-02-01'], '2027-02-01').current, 3)
  assert.equal(s(['2027-02-27', '2027-02-28', '2027-03-01'], '2027-03-01').current, 3)
  assert.equal(s(['2026-12-31', '2027-01-01'], '2027-01-02').current, 2)
  assert.equal(s(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01').current, 3)
})
