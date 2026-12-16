import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const data = join(mkdtempSync(join(tmpdir(), 'habit-')), 'h.json')
const run = (...a) => execFileSync('node', ['habit.js', ...a, '--data', data], { encoding: 'utf8' })

test('streak counts consecutive days', () => {
  run('add', 'read')
  run('done', 'read', '--date', '2027-05-09', '--today', '2027-05-10')
  run('done', 'read', '--today', '2027-05-10')
  const s = JSON.parse(run('streak', 'read', '--json', '--today', '2027-05-10'))
  assert.equal(s.current, 2)
  assert.equal(s.last, '2027-05-10')
})
