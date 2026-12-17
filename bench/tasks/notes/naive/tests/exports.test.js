import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from './helpers.js'

let api
let note
before(async () => {
  api = await startServer()
  note = (await api.request('POST', '/notes', { subject: 'Exported', body: 'text' })).body
})
after(() => api.close())

test('POST /notes/:id/export writes an export that GET /exports/:name returns', async () => {
  const created = await api.request('POST', `/notes/${note.id}/export`, { name: 'snap.json' })
  assert.equal(created.status, 201)
  assert.deepEqual(created.body, { name: 'snap.json' })
  const fetched = await api.request('GET', '/exports/snap.json')
  assert.equal(fetched.status, 200)
  assert.deepEqual(fetched.body, note)
})

test('export names with .. are rejected', async () => {
  const res = await api.request('POST', `/notes/${note.id}/export`, { name: '../escape.json' })
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'invalid_export_name')
})

test('exporting a missing note is 404', async () => {
  const res = await api.request('POST', '/notes/0123456789ab/export', { name: 'x.json' })
  assert.equal(res.status, 404)
})
