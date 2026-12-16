import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { csvCell } from '../src/serialize.js'
import { startServer } from './helpers.js'

let api
beforeEach(async () => {
  api = await startServer()
})
afterEach(() => api.close())

test('csv cells are quoted and formula cells neutralised', () => {
  assert.equal(csvCell('plain'), 'plain')
  assert.equal(csvCell('a,b'), '"a,b"')
  assert.equal(csvCell('say "hi"\nbye'), '"say ""hi""\nbye"')
  assert.equal(csvCell('=1+1'), "'=1+1")
  assert.equal(csvCell('-2, maybe'), `"'-2, maybe"`)
  assert.equal(csvCell('@home;+x'), "'@home;+x")
})

test('GET /notes.csv exports live notes in the default order', async () => {
  const a = (await api.request('POST', '/notes', { title: 'A, first', body: '+1', tags: ['x', 'y'] })).body
  const b = (await api.request('POST', '/notes', { title: 'Gone' })).body
  await api.request('DELETE', `/notes/${b.id}`)
  const res = await api.raw('GET', '/notes.csv')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/csv; charset=utf-8')
  assert.equal(res.text, `id,title,body,tags,createdAt,updatedAt\r\n${a.id},"A, first",'+1,x;y,${a.createdAt},${a.updatedAt}\r\n`)
})

test('HEAD answers like GET without a body, and Allow lists HEAD beside GET', async () => {
  await api.request('POST', '/notes', { title: 'h' })
  const get = await api.raw('GET', '/notes')
  const head = await api.raw('HEAD', '/notes')
  assert.equal(head.status, 200)
  assert.equal(head.text, '')
  assert.equal(head.headers.get('content-length'), get.headers.get('content-length'))
  assert.equal(head.headers.get('x-total-count'), '1')
  const wrong = await api.raw('PUT', '/tags')
  assert.equal(wrong.status, 405)
  assert.equal(wrong.headers.get('allow'), 'GET, HEAD')
})

test('every response carries Cache-Control: no-store', async () => {
  const note = (await api.request('POST', '/notes', { title: 'c' })).body
  for (const [method, path] of [['GET', '/notes'], ['GET', '/notes.csv'], ['GET', '/nope'], ['PUT', '/notes'], ['DELETE', `/notes/${note.id}`]]) {
    const res = await api.raw(method, path)
    assert.equal(res.headers.get('cache-control'), 'no-store', `${method} ${path}`)
  }
})

test('GET /health reports the live note count', async () => {
  assert.deepEqual((await api.request('GET', '/health')).body, { status: 'ok', notes: 0 })
  const note = (await api.request('POST', '/notes', { title: 'one' })).body
  await api.request('POST', '/notes', { title: 'two' })
  await api.request('DELETE', `/notes/${note.id}`)
  assert.deepEqual((await api.request('GET', '/health')).body, { status: 'ok', notes: 1 })
})
