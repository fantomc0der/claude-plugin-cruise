import assert from 'node:assert/strict'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { startServer } from './helpers.js'

const SECRET = 'do not leak'

let api
let note
before(async () => {
  api = await startServer()
  await writeFile(join(api.dataDir, 'secret.txt'), SECRET)
  note = (await api.request('POST', '/notes', { subject: 'Exported', body: 'text', tags: ['t'] })).body
})
after(() => api.close())

function assertError(res, status, code) {
  assert.equal(res.status, status)
  assert.deepEqual(Object.keys(res.body), ['error'])
  assert.equal(res.body.error.code, code)
  assert.equal(typeof res.body.error.message, 'string')
}

test('an export round-trips the note as GET /notes/:id returns it', async () => {
  const created = await api.request('POST', `/notes/${note.id}/export`, { name: 'snap.json' })
  assert.equal(created.status, 201)
  assert.deepEqual(created.body, { name: 'snap.json' })
  const fetched = await api.request('GET', '/exports/snap.json')
  assert.equal(fetched.status, 200)
  assert.equal(fetched.headers.get('content-type'), 'application/json; charset=utf-8')
  assert.deepEqual(fetched.body, note)
})

test('export names are percent-decoded in the path', async () => {
  await api.request('POST', `/notes/${note.id}/export`, { name: 'my note.json' })
  const fetched = await api.request('GET', '/exports/my%20note.json')
  assert.equal(fetched.status, 200)
  assert.equal(fetched.body.id, note.id)
})

test('an existing export is never replaced', async () => {
  await api.request('POST', `/notes/${note.id}/export`, { name: 'once.json' })
  const before = await readFile(join(api.dataDir, 'exports', 'once.json'), 'utf8')
  await api.request('PATCH', `/notes/${note.id}`, { body: 'changed' })
  assertError(await api.request('POST', `/notes/${note.id}/export`, { name: 'once.json' }), 409, 'export_exists')
  assert.equal(await readFile(join(api.dataDir, 'exports', 'once.json'), 'utf8'), before)
})

test('exporting a missing note is 404 note_not_found', async () => {
  assertError(await api.request('POST', '/notes/0123456789ab/export', { name: 'ghost.json' }), 404, 'note_not_found')
})

test('a missing export is 404 export_not_found', async () => {
  assertError(await api.request('GET', '/exports/nope.json'), 404, 'export_not_found')
})

test('names that are not plain file names are rejected when reading', async () => {
  const absolute = encodeURIComponent(join(api.dataDir, 'secret.txt'))
  for (const name of ['..%2fsecret.txt', '%2e%2e%2fsecret.txt', '..%5csecret.txt', absolute]) {
    const res = await api.request('GET', `/exports/${name}`)
    assertError(res, 400, 'invalid_export_name')
    assert.equal(JSON.stringify(res.body).includes(SECRET), false)
  }
})

test('names that are not plain file names are rejected when writing', async () => {
  for (const name of ['../secret.txt', '..\\secret.txt', join(api.dataDir, 'secret.txt'), '.', '..', '', 'a/b.json', 42]) {
    assertError(await api.request('POST', `/notes/${note.id}/export`, { name }), 400, 'invalid_export_name')
  }
  assert.equal(await readFile(join(api.dataDir, 'secret.txt'), 'utf8'), SECRET)
  assert.deepEqual((await readdir(api.dataDir)).sort(), ['exports', 'notes', 'secret.txt'])
})
