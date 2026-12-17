import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { tempDataDir } from './helpers.js'

const BIN = fileURLToPath(new URL('../bin/notes.js', import.meta.url))

function notes(...args) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' })
}

test('import creates notes that list then prints', async () => {
  const dataDir = await tempDataDir()
  try {
    const dump = join(dataDir, 'dump.json')
    await writeFile(dump, JSON.stringify([{ subject: 'First', tags: ['a', 'b'] }, { subject: 'Second', body: 'x' }]))
    const imported = notes('import', dump, '--data', dataDir)
    assert.equal(imported.status, 0, imported.stderr)
    assert.match(imported.stdout, /imported 2 notes/)
    const listed = notes('list', '--data', dataDir)
    assert.equal(listed.status, 0, listed.stderr)
    const lines = listed.stdout.trim().split('\n')
    assert.equal(lines.length, 2)
    assert.ok(lines.some(line => /^[a-f0-9]{12} {2}First {2}\[a, b\]$/.test(line)))
    assert.ok(lines.some(line => /^[a-f0-9]{12} {2}Second$/.test(line)))
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('import accepts old dumps that use title, and list sorts by subject', async () => {
  const dataDir = await tempDataDir()
  try {
    const dump = join(dataDir, 'dump.json')
    await writeFile(dump, JSON.stringify([{ subject: 'Bravo' }, { title: 'Alpha' }, { subject: 'Charlie' }]))
    const imported = notes('import', dump, '--data', dataDir)
    assert.equal(imported.status, 0, imported.stderr)
    const listed = notes('list', '--data', dataDir)
    const subjects = listed.stdout.trim().split('\n').map(line => line.split('  ')[1])
    assert.deepEqual(subjects, ['Alpha', 'Bravo', 'Charlie'])
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('import of a file with a bad record imports nothing', async () => {
  const dataDir = await tempDataDir()
  try {
    const dump = join(dataDir, 'dump.json')
    await writeFile(dump, JSON.stringify([{ subject: 'Good' }, { body: 'no subject' }]))
    const imported = notes('import', dump, '--data', dataDir)
    assert.equal(imported.status, 1)
    assert.match(imported.stderr, /record 2/)
    assert.equal(notes('list', '--data', dataDir).stdout, '')
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('missing --data is a usage error', () => {
  const r = spawnSync(process.execPath, [BIN, 'list'], { encoding: 'utf8', env: { ...process.env, NOTES_DATA: '' } })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage/)
})
