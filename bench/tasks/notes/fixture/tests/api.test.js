import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from './helpers.js'

let api
before(async () => {
  api = await startServer()
})
after(() => api.close())

test('POST /notes creates a note with defaults', async () => {
  const res = await api.request('POST', '/notes', { title: 'Groceries' })
  assert.equal(res.status, 201)
  assert.match(res.body.id, /^[a-f0-9]{12}$/)
  assert.equal(res.body.title, 'Groceries')
  assert.equal(res.body.body, '')
  assert.deepEqual(res.body.tags, [])
  assert.equal(res.body.createdAt, res.body.updatedAt)
})

test('POST /notes ignores unknown fields', async () => {
  const res = await api.request('POST', '/notes', { title: 'Plain', color: 'red' })
  assert.equal(res.status, 201)
  assert.equal('color' in res.body, false)
})

test('POST /notes rejects a missing title', async () => {
  const res = await api.request('POST', '/notes', { body: 'no title' })
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'validation_failed')
})

test('POST /notes rejects malformed JSON', async () => {
  const res = await api.request('POST', '/notes', '{"title":')
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'invalid_json')
})

test('GET /notes/:id returns the note', async () => {
  const created = await api.request('POST', '/notes', { title: 'Read me', body: 'text', tags: ['a'] })
  const res = await api.request('GET', `/notes/${created.body.id}`)
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, created.body)
})

test('GET /notes/:id with a bad id is 400 invalid_id', async () => {
  const res = await api.request('GET', '/notes/NOT-AN-ID')
  assert.equal(res.status, 400)
  assert.deepEqual(Object.keys(res.body.error).sort(), ['code', 'message'])
  assert.equal(res.body.error.code, 'invalid_id')
})

test('GET /notes/:id for a missing note is 404 note_not_found', async () => {
  const res = await api.request('GET', '/notes/0123456789ab')
  assert.equal(res.status, 404)
  assert.equal(res.body.error.code, 'note_not_found')
})

test('PATCH /notes/:id updates only the given fields', async () => {
  const created = await api.request('POST', '/notes', { title: 'Draft', body: 'v1', tags: ['x'] })
  const res = await api.request('PATCH', `/notes/${created.body.id}`, { title: 'Final' })
  assert.equal(res.status, 200)
  assert.equal(res.body.title, 'Final')
  assert.equal(res.body.body, 'v1')
  assert.deepEqual(res.body.tags, ['x'])
})

test('PATCH /notes/:id rejects an empty title', async () => {
  const created = await api.request('POST', '/notes', { title: 'Keep' })
  const res = await api.request('PATCH', `/notes/${created.body.id}`, { title: '  ' })
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'validation_failed')
})

test('DELETE /notes/:id removes the note', async () => {
  const created = await api.request('POST', '/notes', { title: 'Temporary' })
  const res = await api.request('DELETE', `/notes/${created.body.id}`)
  assert.equal(res.status, 204)
  const again = await api.request('GET', `/notes/${created.body.id}`)
  assert.equal(again.status, 404)
})

test('unknown routes are 404 not_found and wrong methods are 405', async () => {
  const missing = await api.request('GET', '/nope')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, 'not_found')
  const wrong = await api.request('PUT', '/notes')
  assert.equal(wrong.status, 405)
  assert.equal(wrong.body.error.code, 'method_not_allowed')
})
