import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from './helpers.js'

let api
before(async () => {
  api = await startServer()
  await api.request('POST', '/notes', { subject: 'Charlie', body: 'Buy oat milk', tags: ['shopping'] })
  await api.request('POST', '/notes', { subject: 'Alpha', body: 'Call the plumber', tags: ['home'] })
  await api.request('POST', '/notes', { subject: 'Bravo', body: 'Renew passport', tags: ['admin', 'Travel'] })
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

test('sort=subject orders notes by subject', async () => {
  const res = await api.request('GET', '/notes?sort=subject')
  assert.deepEqual(res.body.map(n => n.subject), ['Alpha', 'Bravo', 'Charlie'])
})

test('q matches the subject', async () => {
  const res = await api.request('GET', '/notes?q=brav')
  assert.deepEqual(res.body.map(n => n.subject), ['Bravo'])
})

test('sort=title is rejected after the rename', async () => {
  const res = await api.request('GET', '/notes?sort=title')
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'validation_failed')
})

test('an unknown sort key is 400 validation_failed', async () => {
  const res = await api.request('GET', '/notes?sort=size')
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, 'validation_failed')
})
