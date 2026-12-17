import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { startServer } from './helpers.js'

let api
beforeEach(async () => {
  api = await startServer()
})
afterEach(() => api.close())

async function seed(titles, tags = () => []) {
  const notes = []
  for (const [i, title] of titles.entries()) notes.push((await api.request('POST', '/notes', { title, tags: tags(i) })).body)
  return notes
}

test('limit and offset page the sorted notes and X-Total-Count counts them all', async () => {
  await seed(['Echo', 'Alpha', 'Golf', 'Charlie', 'Foxtrot', 'Bravo', 'Delta'])
  const res = await api.request('GET', '/notes?sort=title&limit=3&offset=2')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.map(n => n.title), ['Charlie', 'Delta', 'Echo'])
  assert.equal(res.headers.get('x-total-count'), '7')
})

test('limit and offset outside their ranges are 400 validation_failed', async () => {
  for (const qs of ['limit=0', 'limit=101', 'limit=2.5', 'limit=x', 'offset=-1']) {
    const res = await api.request('GET', `/notes?${qs}`)
    assert.equal(res.status, 400, qs)
    assert.equal(res.body.error.code, 'validation_failed')
  }
  assert.equal((await api.request('GET', '/notes?limit=100')).status, 200)
})

test('X-Total-Count counts after filtering and before paging', async () => {
  await seed(['a', 'b', 'c', 'd', 'e', 'f'], i => (i % 3 === 0 ? ['home'] : ['work']))
  const res = await api.request('GET', '/notes?tag=WORK&limit=2')
  assert.equal(res.body.length, 2)
  assert.equal(res.headers.get('x-total-count'), '4')
})

test('createdAfter and createdBefore are exclusive bounds', async () => {
  await mkdir(join(api.dataDir, 'notes'), { recursive: true })
  for (let day = 1; day <= 5; day++) {
    const id = `00000000000${day}`
    const at = `2024-01-0${day}T00:00:00.000Z`
    await writeFile(join(api.dataDir, 'notes', `${id}.json`), JSON.stringify({ id, title: `day ${day}`, body: '', tags: [], createdAt: at, updatedAt: at }))
  }
  const after = await api.request('GET', '/notes?createdAfter=2024-01-02T00:00:00.000Z')
  assert.deepEqual(after.body.map(n => n.title), ['day 3', 'day 4', 'day 5'])
  const both = await api.request('GET', '/notes?createdAfter=2024-01-02T00:00:00.000Z&createdBefore=2024-01-04T00:00:00.000Z')
  assert.deepEqual(both.body.map(n => n.title), ['day 3'])
  assert.equal(both.body[0].version, 1)
  assert.equal((await api.request('GET', '/notes?createdBefore=soon')).status, 400)
})

test('an unknown deleted value is 400 validation_failed', async () => {
  const res = await api.request('GET', '/notes?deleted=yes')
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'validation_failed')
})
