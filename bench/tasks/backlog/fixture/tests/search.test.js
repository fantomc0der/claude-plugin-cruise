import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from './helpers.js'

let api
before(async () => {
  api = await startServer()
  await api.request('POST', '/notes', { title: 'Charlie', body: 'Buy oat milk', tags: ['shopping'] })
  await api.request('POST', '/notes', { title: 'Alpha', body: 'Call the plumber', tags: ['home'] })
  await api.request('POST', '/notes', { title: 'Bravo', body: 'Renew passport', tags: ['admin', 'Travel'] })
})
after(() => api.close())

test('q matches the body case-insensitively', async () => {
  const res = await api.request('GET', '/notes?q=PLUMBER')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.map(n => n.body), ['Call the plumber'])
})

test('q matches a whole tag', async () => {
  const res = await api.request('GET', '/notes?q=travel')
  assert.deepEqual(res.body.map(n => n.body), ['Renew passport'])
  const partial = await api.request('GET', '/notes?q=trav')
  assert.deepEqual(partial.body, [])
})

test('sort=title orders notes by title', async () => {
  const res = await api.request('GET', '/notes?sort=title')
  assert.deepEqual(res.body.map(n => n.title), ['Alpha', 'Bravo', 'Charlie'])
})

test('an unknown sort key is 400 validation_failed', async () => {
  const res = await api.request('GET', '/notes?sort=size')
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'validation_failed')
})
