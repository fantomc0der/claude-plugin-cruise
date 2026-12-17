import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { startServer } from './helpers.js'

let api
beforeEach(async () => {
  api = await startServer()
})
afterEach(() => api.close())

test('limit and offset page the notes', async () => {
  for (const title of ['C', 'A', 'B']) await api.request('POST', '/notes', { title })
  const res = await api.request('GET', '/notes?sort=title&limit=2&offset=1')
  assert.deepEqual(res.body.map(n => n.title), ['B', 'C'])
  assert.equal((await api.request('GET', '/notes?limit=0')).status, 400)
})

test('delete is soft and restore brings the note back', async () => {
  const note = (await api.request('POST', '/notes', { title: 'x' })).body
  assert.equal((await api.request('DELETE', `/notes/${note.id}`)).status, 204)
  assert.equal((await api.request('GET', `/notes/${note.id}`)).status, 404)
  assert.equal((await api.request('GET', '/notes?deleted=only')).body.length, 1)
  assert.equal((await api.request('POST', `/notes/${note.id}/restore`)).status, 200)
  assert.equal((await api.request('GET', `/notes/${note.id}`)).status, 200)
})

test('version goes up on PATCH and a stale one is rejected', async () => {
  const note = (await api.request('POST', '/notes', { title: 'x' })).body
  assert.equal(note.version, 1)
  assert.equal((await api.request('PATCH', `/notes/${note.id}`, { body: 'b' })).body.version, 2)
  assert.equal((await api.request('PATCH', `/notes/${note.id}`, { body: 'c', version: 1 })).status, 409)
})

test('tags are normalised and counted', async () => {
  const note = (await api.request('POST', '/notes', { title: 'x', tags: [' A', 'a', 'B'] })).body
  assert.deepEqual(note.tags, ['a', 'b'])
  assert.deepEqual((await api.request('GET', '/tags')).body, [{ tag: 'a', count: 1 }, { tag: 'b', count: 1 }])
})

test('health and csv', async () => {
  await api.request('POST', '/notes', { title: 'a, b' })
  assert.deepEqual((await api.request('GET', '/health')).body, { status: 'ok', notes: 1 })
  const csv = await api.raw('GET', '/notes.csv')
  assert.match(csv.text, /^id,title,body,tags,createdAt,updatedAt\r\n[a-f0-9]{12},"a, b",/)
})
