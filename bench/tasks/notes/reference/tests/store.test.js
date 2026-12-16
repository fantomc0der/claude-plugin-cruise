import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { NoteStore } from '../src/store.js'
import { tempDataDir } from './helpers.js'

test('notes are stored as one JSON file each under <dataDir>/notes', async () => {
  const dataDir = await tempDataDir()
  try {
    const store = new NoteStore(dataDir)
    const note = await store.create({ subject: 'On disk', tags: ['t'] })
    const raw = JSON.parse(await readFile(join(dataDir, 'notes', `${note.id}.json`), 'utf8'))
    assert.deepEqual(raw, note)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('list returns nothing for a fresh data directory', async () => {
  const dataDir = await tempDataDir()
  try {
    assert.deepEqual(await new NoteStore(dataDir).list(), [])
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('get rejects invalid ids without touching the disk', async () => {
  const store = new NoteStore(join('does', 'not', 'exist'))
  assert.equal(await store.get('../../etc/passwd'), null)
})

test('a NoteStore needs a data directory', () => {
  assert.throws(() => new NoteStore(), /dataDir/)
})
