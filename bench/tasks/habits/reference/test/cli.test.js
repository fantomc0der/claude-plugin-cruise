import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const entry = join(dirname(fileURLToPath(import.meta.url)), '..', 'habit.js')
const root = mkdtempSync(join(tmpdir(), 'habits-test-'))
after(() => rmSync(root, { recursive: true, force: true }))

let n = 0
const freshFile = () => join(root, String(++n), 'data', 'habits.json')

function habit(file, ...args) {
  const r = spawnSync(process.execPath, [entry, ...args, '--data', file], { encoding: 'utf8' })
  return { code: r.status, stdout: r.stdout, stderr: r.stderr }
}

function json(file, ...args) {
  const r = habit(file, ...args, '--json')
  assert.equal(r.code, 0, r.stderr)
  return JSON.parse(r.stdout)
}

test('add, check in, and read a streak back from the data file', () => {
  const file = freshFile()
  assert.equal(habit(file, 'add', 'Read').code, 0)
  assert.ok(existsSync(file))
  for (const d of ['2027-05-08', '2027-05-09', '2027-05-10']) assert.equal(habit(file, 'done', 'read', '--date', d, '--today', '2027-05-10').code, 0)
  assert.deepEqual(json(file, 'streak', ' READ ', '--today', '2027-05-11'), { habit: 'Read', current: 3, longest: 3, last: '2027-05-10' })
  assert.deepEqual(json(file, 'streak', 'read', '--today', '2027-05-12'), { habit: 'Read', current: 0, longest: 3, last: '2027-05-10' })
})

test('list is sorted by name', () => {
  const file = freshFile()
  for (const name of ['walk', 'Read', 'stretch']) habit(file, 'add', name)
  assert.deepEqual(json(file, 'list', '--today', '2027-05-10').map(h => h.habit), ['Read', 'stretch', 'walk'])
})

test('errors exit 1 with a message and change nothing', () => {
  const file = freshFile()
  habit(file, 'add', 'read')
  const cases = [
    ['add', 'Read'],
    ['done', 'nope'],
    ['streak', 'nope'],
    ['done', 'read', '--date', '2027-02-29', '--today', '2027-03-10'],
    ['done', 'read', '--date', '2027-05-11', '--today', '2027-05-10'],
    ['done', 'read', '--today', '2027-04-31'],
    ['fly'],
  ]
  for (const args of cases) {
    const r = habit(file, ...args)
    assert.equal(r.code, 1, args.join(' '))
    assert.match(r.stderr, /\S/)
  }
  assert.equal(json(file, 'streak', 'read', '--today', '2027-05-10').last, null)
})
