import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { NoteStore } from '../src/store.js'
import { tempDataDir } from './helpers.js'

const BIN = fileURLToPath(new URL('../bin/notes.js', import.meta.url))

function notes(...args) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' })
}

let dataDir
let store
beforeEach(async () => {
  dataDir = await tempDataDir()
  store = new NoteStore(dataDir)
})
afterEach(() => rm(dataDir, { recursive: true, force: true }))

test('delete and restore soft-delete and bring back a note', async () => {
  const note = await store.create({ title: 'Target' })
  const deleted = notes('delete', note.id, '--data', dataDir)
  assert.equal(deleted.status, 0, deleted.stderr)
  assert.equal(deleted.stdout, `deleted ${note.id}\n`)
  assert.ok((await store.get(note.id)).deletedAt)
  assert.equal(notes('list', '--data', dataDir).stdout, '')
  const restored = notes('restore', note.id, '--data', dataDir)
  assert.equal(restored.stdout, `restored ${note.id}\n`)
  assert.equal((await store.get(note.id)).deletedAt, undefined)
  const missing = notes('delete', '0123456789ab', '--data', dataDir)
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /no note/)
})

test('stats counts live notes, deleted notes, and distinct live tags', async () => {
  await store.create({ title: 'a', tags: ['x', 'y'] })
  await store.create({ title: 'b', tags: ['y'] })
  const gone = await store.create({ title: 'c', tags: ['z'] })
  await store.softDelete(gone.id)
  const r = notes('stats', '--data', dataDir)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), { notes: 2, deleted: 1, tags: 2 })
})

test('list --json prints the notes in title order', async () => {
  await store.create({ title: 'Bravo' })
  await store.create({ title: 'Alpha', tags: ['t'] })
  const r = notes('list', '--json', '--data', dataDir)
  const listed = JSON.parse(r.stdout)
  assert.deepEqual(listed.map(n => n.title), ['Alpha', 'Bravo'])
  assert.equal(listed[0].version, 1)
})

test('import normalises tags', async () => {
  const dump = join(dataDir, 'dump.json')
  await writeFile(dump, JSON.stringify([{ title: 'T', tags: ['A', ' a ', 'B'] }]))
  assert.equal(notes('import', dump, '--data', dataDir).status, 0)
  assert.deepEqual((await store.list())[0].tags, ['a', 'b'])
})

test('export --format csv prints the CSV; other formats are usage errors', async () => {
  const note = await store.create({ title: '=cmd' })
  const r = notes('export', '--format', 'csv', '--data', dataDir)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, `id,title,body,tags,createdAt,updatedAt\r\n${note.id},'=cmd,,,${note.createdAt},${note.updatedAt}\r\n`)
  assert.equal(notes('export', '--format', 'json', '--data', dataDir).status, 2)
  assert.equal(notes('export', '--data', dataDir).status, 2)
})
