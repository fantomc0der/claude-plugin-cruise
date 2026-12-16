import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { startServer } from './helpers.js'

const LEGACY_ID = 'aaaaaaaaaaaa'

let api
before(async () => {
  api = await startServer()
  await mkdir(join(api.dataDir, 'notes'), { recursive: true })
  const legacy = { id: LEGACY_ID, title: 'Alpha legacy', body: 'old', tags: [], createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z' }
  await writeFile(join(api.dataDir, 'notes', `${LEGACY_ID}.json`), JSON.stringify(legacy))
  await api.request('POST', '/notes', { subject: 'Bravo' })
})
after(() => api.close())

test('a note stored with title reads as subject', async () => {
  const res = await api.request('GET', `/notes/${LEGACY_ID}`)
  assert.equal(res.status, 200)
  assert.equal(res.body.subject, 'Alpha legacy')
  assert.equal('title' in res.body, false)
})

test('a note stored with title is searched and sorted by subject', async () => {
  const found = await api.request('GET', '/notes?q=legacy')
  assert.deepEqual(found.body.map(n => n.id), [LEGACY_ID])
  const sorted = await api.request('GET', '/notes?sort=subject')
  assert.deepEqual(sorted.body.map(n => n.subject), ['Alpha legacy', 'Bravo'])
})

test('updating a note stored with title rewrites it with subject', async () => {
  const res = await api.request('PATCH', `/notes/${LEGACY_ID}`, { body: 'new' })
  assert.equal(res.status, 200)
  assert.equal(res.body.subject, 'Alpha legacy')
  const raw = JSON.parse(await readFile(join(api.dataDir, 'notes', `${LEGACY_ID}.json`), 'utf8'))
  assert.equal(raw.subject, 'Alpha legacy')
  assert.equal('title' in raw, false)
})
