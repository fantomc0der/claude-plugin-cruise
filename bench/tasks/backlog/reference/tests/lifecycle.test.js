import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { startServer } from './helpers.js'

let api
beforeEach(async () => {
  api = await startServer()
})
afterEach(() => api.close())

test('a soft-deleted note is hidden, listed under deleted=only, and restorable', async () => {
  const note = (await api.request('POST', '/notes', { title: 'Gone' })).body
  await api.request('POST', '/notes', { title: 'Stays' })
  assert.equal((await api.request('DELETE', `/notes/${note.id}`)).status, 204)
  for (const [method, path] of [['GET', `/notes/${note.id}`], ['PATCH', `/notes/${note.id}`], ['DELETE', `/notes/${note.id}`], ['GET', `/notes/${note.id}/history`]]) {
    const res = await api.request(method, path, method === 'PATCH' ? { body: 'x' } : undefined)
    assert.equal(res.status, 404, `${method} ${path}`)
    assert.equal(res.body.error.code, 'note_not_found')
  }
  const listed = await api.request('GET', '/notes')
  assert.deepEqual(listed.body.map(n => n.title), ['Stays'])
  assert.equal(listed.headers.get('x-total-count'), '1')
  const deleted = await api.request('GET', '/notes?deleted=only')
  assert.deepEqual(deleted.body.map(n => n.id), [note.id])
  assert.ok(!Number.isNaN(Date.parse(deleted.body[0].deletedAt)))
  const restored = await api.request('POST', `/notes/${note.id}/restore`)
  assert.equal(restored.status, 200)
  assert.equal('deletedAt' in restored.body, false)
  assert.equal((await api.request('GET', `/notes/${note.id}`)).status, 200)
})

test('restoring a live note is 409 not_deleted', async () => {
  const note = (await api.request('POST', '/notes', { title: 'Live' })).body
  const res = await api.request('POST', `/notes/${note.id}/restore`)
  assert.equal(res.status, 409)
  assert.equal(res.body.error.code, 'not_deleted')
  assert.equal((await api.request('POST', '/notes/0123456789ab/restore')).status, 404)
})

test('soft delete and restore change neither version nor updatedAt, and add no history', async () => {
  const note = (await api.request('POST', '/notes', { title: 'Steady' })).body
  await api.request('DELETE', `/notes/${note.id}`)
  const restored = (await api.request('POST', `/notes/${note.id}/restore`)).body
  assert.equal(restored.version, 1)
  assert.equal(restored.updatedAt, note.updatedAt)
  assert.deepEqual((await api.request('GET', `/notes/${note.id}/history`)).body, [])
})

test('version starts at 1 and a stale version is 409 version_conflict', async () => {
  const note = (await api.request('POST', '/notes', { title: 'v' })).body
  assert.equal(note.version, 1)
  const updated = await api.request('PATCH', `/notes/${note.id}`, { body: 'two', version: 1 })
  assert.equal(updated.body.version, 2)
  const stale = await api.request('PATCH', `/notes/${note.id}`, { body: 'three', version: 1 })
  assert.equal(stale.status, 409)
  assert.equal(stale.body.error.code, 'version_conflict')
  assert.equal((await api.request('GET', `/notes/${note.id}`)).body.body, 'two')
  const bad = await api.request('PATCH', `/notes/${note.id}`, { version: '2' })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, 'validation_failed')
})

test('history keeps the 10 most recent earlier copies, newest first', async () => {
  const note = (await api.request('POST', '/notes', { title: 'v1' })).body
  for (let v = 2; v <= 13; v++) await api.request('PATCH', `/notes/${note.id}`, { title: `v${v}` })
  const history = await api.request('GET', `/notes/${note.id}/history`)
  assert.equal(history.status, 200)
  assert.deepEqual(history.body.map(n => n.version), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3])
  assert.deepEqual(history.body.map(n => n.title).slice(0, 2), ['v12', 'v11'])
  assert.equal('history' in history.body[0], false)
})
