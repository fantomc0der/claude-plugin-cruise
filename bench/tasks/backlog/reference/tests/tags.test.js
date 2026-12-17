import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { startServer } from './helpers.js'

let api
beforeEach(async () => {
  api = await startServer()
})
afterEach(() => api.close())

test('tags are trimmed, lower-cased, and de-duplicated in order', async () => {
  const note = (await api.request('POST', '/notes', { title: 't', tags: [' Work ', 'work', 'URGENT', 'home'] })).body
  assert.deepEqual(note.tags, ['work', 'urgent', 'home'])
  const updated = (await api.request('PATCH', `/notes/${note.id}`, { tags: ['B', 'a', 'b'] })).body
  assert.deepEqual(updated.tags, ['b', 'a'])
})

test('more than 10 tags after normalisation is 400', async () => {
  const eleven = Array.from({ length: 11 }, (_, i) => `t${i}`)
  assert.equal((await api.request('POST', '/notes', { title: 'x', tags: eleven })).status, 400)
  const tenAfterDedup = [...eleven.slice(0, 10), 'T0', ' t1 ']
  assert.equal((await api.request('POST', '/notes', { title: 'x', tags: tenAfterDedup })).status, 201)
})

test('GET /tags counts live notes, by count then tag', async () => {
  await api.request('POST', '/notes', { title: '1', tags: ['b', 'a'] })
  await api.request('POST', '/notes', { title: '2', tags: ['a', 'c'] })
  await api.request('POST', '/notes', { title: '3', tags: ['c', 'b'] })
  await api.request('POST', '/notes', { title: '4', tags: ['a'] })
  const gone = (await api.request('POST', '/notes', { title: '5', tags: ['c', 'z'] })).body
  await api.request('DELETE', `/notes/${gone.id}`)
  const res = await api.request('GET', '/tags')
  assert.deepEqual(res.body, [{ tag: 'a', count: 3 }, { tag: 'b', count: 2 }, { tag: 'c', count: 2 }])
})
