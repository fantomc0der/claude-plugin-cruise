import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatDay, localToday, parseDate } from '../lib/dates.js'

test('parseDate accepts real calendar dates and round-trips through formatDay', () => {
  for (const s of ['1970-01-01', '2027-01-31', '2027-12-31', '2028-02-29', '2000-02-29']) {
    assert.equal(formatDay(parseDate(s)), s)
  }
  assert.equal(parseDate('2027-01-01') - parseDate('2026-12-31'), 1)
})

test('parseDate rejects impossible dates and other formats', () => {
  for (const s of ['2027-02-29', '1900-02-29', '2027-04-31', '2027-13-01', '2027-00-10', '2027-01-00', '2027-1-5', '27-01-05', '2027-01-05T00:00', 'today', '']) {
    assert.equal(parseDate(s), null, s)
  }
})

test('localToday uses local calendar fields', () => {
  assert.equal(localToday(new Date(2027, 0, 9, 23, 59)), '2027-01-09')
  assert.equal(localToday(new Date(2028, 1, 29, 0, 1)), '2028-02-29')
})
