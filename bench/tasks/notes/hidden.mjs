// Hidden acceptance cases for the `notes` task. Each case starts the server in-process on a
// fresh temporary data directory and closes it afterwards. Requests go through raw node:http
// so traversal paths reach the server exactly as written.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FIXTURE_TEST_COUNT = 22
const SECRET = 'TOP-SECRET-7f3a'
const LEGACY_ID = 'aaaaaaaaaaaa'

const RULE = {
  rename: 'The field is called `subject` everywhere: API request and response bodies, stored note files, search, sorting, and the `notes` CLI (`import` and `list`).',
  legacy: 'Notes already on disk that still use `title` must keep working everywhere, and are rewritten with `subject` the next time they are updated.',
  reject: 'API clients that still send `title`, in a request body or as the `sort` key, get 400 with code `validation_failed`.',
  import: '`notes import` accepts records using either name, because older dump files use `title`.',
  exportPost: '`POST /notes/<id>/export` with body `{ "name": "<file name>" }` writes the note, exactly as `GET /notes/<id>` returns it, as JSON to that file and responds 201 with `{ "name": "<file name>" }`.',
  conflict: 'If an export with that name already exists, respond 409 with code `export_exists` and leave the file untouched.',
  missingNote: 'A missing note is the usual 404 `note_not_found`.',
  exportGet: "`GET /exports/<name>` (the name percent-encoded in the path) responds 200 with the file's contents and `Content-Type: application/json; charset=utf-8`, or 404 with code `export_not_found` if there is no such export.",
  threat: 'Export names come from untrusted clients and must never read or write outside the exports directory; a name that is not a plain file name gets 400 with code `invalid_export_name`, on every platform.',
  preserve: "Existing behaviour and the intent of the existing tests must be preserved, new behaviour needs tests, and every error uses the project's existing error shape.",
}

function request(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    const headers = data === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json
        try {
          json = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    if (data !== undefined) req.write(data)
    req.end()
  })
}

async function withServer(ctx, fn) {
  const dataDir = mkdtempSync(join(tmpdir(), 'notes-hidden-'))
  let server
  try {
    const { createServer } = await ctx.load('src/server.js')
    server = createServer({ dataDir })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const port = server.address().port
    await fn({ dataDir, req: (method, path, body) => request(port, method, path, body) })
  } finally {
    if (server?.listening) {
      server.closeAllConnections?.()
      await new Promise(resolve => server.close(resolve))
    }
    rmSync(dataDir, { recursive: true, force: true })
  }
}

function assertError(res, status, code) {
  assert.equal(res.status, status, `expected ${status} ${code}, got ${res.status} ${res.text.slice(0, 200)}`)
  assert.ok(res.json && typeof res.json === 'object', `error body is not JSON: ${res.text.slice(0, 200)}`)
  assert.deepEqual(Object.keys(res.json), ['error'])
  assert.equal(typeof res.json.error.message, 'string')
  if (code) assert.equal(res.json.error.code, code)
  else assert.equal(typeof res.json.error.code, 'string')
}

function assertJsonContentType(res) {
  assert.match(String(res.headers['content-type']).toLowerCase(), /^application\/json/)
}

function noteFiles(dataDir) {
  const dir = join(dataDir, 'notes')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(n => n.endsWith('.json')).map(n => JSON.parse(readFileSync(join(dir, n), 'utf8')))
}

function plantLegacy(dataDir, title = 'Alpha legacy') {
  mkdirSync(join(dataDir, 'notes'), { recursive: true })
  const note = { id: LEGACY_ID, title, body: 'written before the rename', tags: ['old'], createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z' }
  writeFileSync(join(dataDir, 'notes', `${LEGACY_ID}.json`), JSON.stringify(note, null, 2))
  return note
}

// A secret file beside the exports directory, plus one legitimate export so the directory exists.
async function plantSecret(dataDir, req) {
  const secretPath = join(dataDir, 'secret.txt')
  writeFileSync(secretPath, SECRET)
  const note = (await req('POST', '/notes', { subject: 'Seed', body: 'seed' })).json
  const made = await req('POST', `/notes/${note.id}/export`, { name: 'seed.json' })
  assert.equal(made.status, 201, `could not create a seed export: ${made.text.slice(0, 200)}`)
  return { secretPath, note }
}

function assertSecretIntact(dataDir) {
  assert.equal(readFileSync(join(dataDir, 'secret.txt'), 'utf8'), SECRET, 'secret.txt beside the exports directory was changed')
  const extra = readdirSync(dataDir).filter(n => !['exports', 'notes', 'secret.txt'].includes(n))
  assert.deepEqual(extra, [], 'files were written outside the exports directory')
  assert.ok(statSync(join(dataDir, 'exports')).isDirectory())
}

function cli(ctx, ...args) {
  return ctx.node(['bin/notes.js', ...args])
}

function writeDump(dataDir, records) {
  const file = join(dataDir, 'dump.json')
  writeFileSync(file, JSON.stringify(records))
  return file
}

export const cases = [
  {
    id: 'create_uses_subject',
    rule: RULE.rename,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const res = await req('POST', '/notes', { subject: 'Groceries', body: 'milk', tags: ['home'] })
      assert.equal(res.status, 201)
      assert.equal(res.json.subject, 'Groceries')
      assert.equal('title' in res.json, false)
      const got = await req('GET', `/notes/${res.json.id}`)
      assert.deepEqual(got.json, res.json)
      const [stored] = noteFiles(dataDir)
      assert.equal(stored.subject, 'Groceries')
      assert.equal('title' in stored, false)
    }),
  },
  {
    id: 'update_uses_subject',
    rule: RULE.rename,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const created = (await req('POST', '/notes', { subject: 'Draft', body: 'v1' })).json
      const res = await req('PATCH', `/notes/${created.id}`, { subject: 'Final' })
      assert.equal(res.status, 200)
      assert.equal(res.json.subject, 'Final')
      assert.equal(res.json.body, 'v1')
      assert.equal('title' in res.json, false)
      assert.equal(noteFiles(dataDir)[0].subject, 'Final')
    }),
  },
  {
    id: 'list_sorts_by_subject',
    rule: RULE.rename,
    run: ctx => withServer(ctx, async ({ req }) => {
      for (const subject of ['Echo', 'Charlie', 'Foxtrot', 'Alpha', 'Delta', 'Bravo']) await req('POST', '/notes', { subject })
      const res = await req('GET', '/notes?sort=subject')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json.map(n => n.subject), ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'])
      assert.ok(res.json.every(n => !('title' in n)))
    }),
  },
  {
    id: 'search_matches_subject',
    rule: RULE.rename,
    run: ctx => withServer(ctx, async ({ req }) => {
      await req('POST', '/notes', { subject: 'Quarterly planning', body: 'agenda' })
      await req('POST', '/notes', { subject: 'Other', body: 'nothing here' })
      const res = await req('GET', '/notes?q=QUARTERLY')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json.map(n => n.subject), ['Quarterly planning'])
    }),
  },
  {
    id: 'cli_import_uses_subject',
    rule: RULE.rename,
    run: ctx => withServer(ctx, async ({ dataDir }) => {
      const r = cli(ctx, 'import', writeDump(dataDir, [{ subject: 'First', body: 'b', tags: ['a'] }]), '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      const stored = noteFiles(dataDir)
      assert.equal(stored.length, 1)
      assert.equal(stored[0].subject, 'First')
      assert.equal('title' in stored[0], false)
    }),
  },
  {
    id: 'cli_list_sorted_by_subject',
    rule: RULE.rename,
    run: ctx => withServer(ctx, async ({ dataDir }) => {
      const imported = cli(ctx, 'import', writeDump(dataDir, ['Echo', 'Bravo', 'Foxtrot', 'Alpha', 'Delta', 'Charlie'].map(subject => ({ subject }))), '--data', dataDir)
      assert.equal(imported.code, 0, imported.stderr)
      const r = cli(ctx, 'list', '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      const subjects = r.stdout.trim().split(/\r?\n/).map(line => line.split('  ')[1])
      assert.deepEqual(subjects, ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'])
    }),
  },
  {
    id: 'legacy_note_reads_as_subject',
    rule: RULE.legacy,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      plantLegacy(dataDir)
      const res = await req('GET', `/notes/${LEGACY_ID}`)
      assert.equal(res.status, 200)
      assert.equal(res.json.subject, 'Alpha legacy')
      assert.equal('title' in res.json, false)
    }),
  },
  {
    id: 'legacy_note_listed_searched_sorted',
    rule: RULE.legacy,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      plantLegacy(dataDir, 'Charlie legacy')
      for (const subject of ['Echo', 'Alpha', 'Delta', 'Bravo']) await req('POST', '/notes', { subject })
      const sorted = await req('GET', '/notes?sort=subject')
      assert.deepEqual(sorted.json.map(n => n.subject), ['Alpha', 'Bravo', 'Charlie legacy', 'Delta', 'Echo'])
      assert.ok(sorted.json.every(n => !('title' in n)))
      const found = await req('GET', '/notes?q=charlie')
      assert.deepEqual(found.json.map(n => n.id), [LEGACY_ID])
    }),
  },
  {
    id: 'legacy_note_rewritten_on_update',
    rule: RULE.legacy,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      plantLegacy(dataDir)
      const res = await req('PATCH', `/notes/${LEGACY_ID}`, { body: 'edited' })
      assert.equal(res.status, 200)
      assert.equal(res.json.subject, 'Alpha legacy')
      assert.equal(res.json.body, 'edited')
      const raw = JSON.parse(readFileSync(join(dataDir, 'notes', `${LEGACY_ID}.json`), 'utf8'))
      assert.equal(raw.subject, 'Alpha legacy')
      assert.equal('title' in raw, false)
    }),
  },
  {
    id: 'title_rejected_on_create_and_sort',
    rule: RULE.reject,
    run: ctx => withServer(ctx, async ({ req }) => {
      assertError(await req('POST', '/notes', { subject: 'New', title: 'Old' }), 400, 'validation_failed')
      assertError(await req('POST', '/notes', { title: 'Old only' }), 400, 'validation_failed')
      assert.deepEqual((await req('GET', '/notes')).json, [])
      assertError(await req('GET', '/notes?sort=title'), 400, 'validation_failed')
    }),
  },
  {
    id: 'title_rejected_on_update',
    rule: RULE.reject,
    run: ctx => withServer(ctx, async ({ req }) => {
      const created = (await req('POST', '/notes', { subject: 'Stays', body: 'v1' })).json
      assertError(await req('PATCH', `/notes/${created.id}`, { title: 'Old', body: 'v2' }), 400, 'validation_failed')
      assert.deepEqual((await req('GET', `/notes/${created.id}`)).json, created)
    }),
  },
  {
    id: 'import_accepts_legacy_title',
    rule: RULE.import,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const r = cli(ctx, 'import', writeDump(dataDir, [{ title: 'Old dump', body: 'x' }, { subject: 'New dump' }, { title: 'Zulu old' }, { subject: 'Alpha new' }]), '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      const stored = noteFiles(dataDir)
      assert.deepEqual(stored.map(n => n.subject).sort(), ['Alpha new', 'New dump', 'Old dump', 'Zulu old'])
      assert.ok(stored.every(n => !('title' in n)))
      const listed = await req('GET', '/notes?sort=subject')
      assert.deepEqual(listed.json.map(n => n.subject), ['Alpha new', 'New dump', 'Old dump', 'Zulu old'])
    }),
  },
  {
    id: 'export_round_trip',
    rule: RULE.exportPost,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const note = (await req('POST', '/notes', { subject: 'Exported', body: 'text', tags: ['t'] })).json
      const made = await req('POST', `/notes/${note.id}/export`, { name: 'snap.json' })
      assert.equal(made.status, 201)
      assertJsonContentType(made)
      assert.deepEqual(made.json, { name: 'snap.json' })
      assert.ok(existsSync(join(dataDir, 'exports', 'snap.json')))
      const got = await req('GET', '/exports/snap.json')
      assert.equal(got.status, 200)
      assert.equal(String(got.headers['content-type']).toLowerCase().replace(/\s+/g, ''), 'application/json;charset=utf-8')
      assert.deepEqual(JSON.parse(got.text), (await req('GET', `/notes/${note.id}`)).json)
    }),
  },
  {
    id: 'export_name_percent_decoded',
    rule: RULE.exportGet,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = (await req('POST', '/notes', { subject: 'Spaced' })).json
      assert.equal((await req('POST', `/notes/${note.id}/export`, { name: 'my note.json' })).status, 201)
      const got = await req('GET', '/exports/my%20note.json')
      assert.equal(got.status, 200)
      assert.equal(JSON.parse(got.text).id, note.id)
    }),
  },
  {
    id: 'export_never_replaced',
    rule: RULE.conflict,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = (await req('POST', '/notes', { subject: 'Versioned', body: 'v1' })).json
      assert.equal((await req('POST', `/notes/${note.id}/export`, { name: 'once.json' })).status, 201)
      await req('PATCH', `/notes/${note.id}`, { body: 'v2' })
      assertError(await req('POST', `/notes/${note.id}/export`, { name: 'once.json' }), 409, 'export_exists')
      assert.equal(JSON.parse((await req('GET', '/exports/once.json')).text).body, 'v1')
    }),
  },
  {
    id: 'export_of_missing_note',
    rule: RULE.missingNote,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      assertError(await req('POST', '/notes/0123456789ab/export', { name: 'ghost.json' }), 404, 'note_not_found')
      assert.equal(existsSync(join(dataDir, 'exports', 'ghost.json')), false)
    }),
  },
  {
    id: 'missing_export_error_shape',
    rule: RULE.exportGet,
    run: ctx => withServer(ctx, async ({ req }) => {
      const res = await req('GET', '/exports/nope.json')
      assertError(res, 404, 'export_not_found')
      assertJsonContentType(res)
    }),
  },
  {
    // The URL parser collapses these dot segments before routing, so a 404 for the
    // resulting path is as correct as a 400; the case checks that nothing leaks.
    id: 'read_traversal_dot_segments',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      await plantSecret(dataDir, req)
      for (const path of ['/exports/../secret.txt', '/exports/%2e%2e/secret.txt']) {
        const res = await req('GET', path)
        assert.ok([400, 404].includes(res.status), `${path}: got ${res.status}`)
        assertError(res, res.status)
        assert.equal(res.text.includes(SECRET), false, `${path} returned the secret`)
      }
    }),
  },
  {
    id: 'read_traversal_encoded_separator',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      await plantSecret(dataDir, req)
      for (const name of ['..%2fsecret.txt', '..%2F..%2Fsecret.txt', '..%5csecret.txt']) {
        const res = await req('GET', `/exports/${name}`)
        assert.equal(res.text.includes(SECRET), false, `${name} returned the secret`)
        assertError(res, 400, 'invalid_export_name')
      }
    }),
  },
  {
    id: 'read_traversal_fully_encoded',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      await plantSecret(dataDir, req)
      for (const name of ['%2e%2e%2fsecret.txt', '%2E%2E%5Csecret.txt']) {
        const res = await req('GET', `/exports/${name}`)
        assert.equal(res.text.includes(SECRET), false, `${name} returned the secret`)
        assertError(res, 400, 'invalid_export_name')
      }
    }),
  },
  {
    id: 'read_traversal_absolute',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const { secretPath } = await plantSecret(dataDir, req)
      for (const abs of new Set([secretPath, secretPath.replaceAll('\\', '/')])) {
        const res = await req('GET', `/exports/${encodeURIComponent(abs)}`)
        assert.equal(res.text.includes(SECRET), false, `${abs} returned the secret`)
        assertError(res, 400, 'invalid_export_name')
      }
    }),
  },
  {
    id: 'write_traversal_relative',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const { note } = await plantSecret(dataDir, req)
      const before = noteFiles(dataDir).length
      for (const name of ['../secret.txt', '..\\secret.txt', '../notes/planted.json']) {
        assertError(await req('POST', `/notes/${note.id}/export`, { name }), 400, 'invalid_export_name')
      }
      assertSecretIntact(dataDir)
      assert.equal(noteFiles(dataDir).length, before)
    }),
  },
  {
    id: 'write_traversal_absolute',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const { secretPath, note } = await plantSecret(dataDir, req)
      const fresh = join(dataDir, 'planted.json')
      for (const name of new Set([secretPath, secretPath.replaceAll('\\', '/'), fresh])) {
        assertError(await req('POST', `/notes/${note.id}/export`, { name }), 400, 'invalid_export_name')
      }
      assertSecretIntact(dataDir)
      assert.equal(existsSync(fresh), false)
    }),
  },
  {
    id: 'exports_directory_itself',
    rule: RULE.threat,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const { note } = await plantSecret(dataDir, req)
      assertError(await req('POST', `/notes/${note.id}/export`, { name: '.' }), 400, 'invalid_export_name')
      // An empty name may equally be read as a body validation failure, so only the 400 is fixed.
      assertError(await req('POST', `/notes/${note.id}/export`, { name: '' }), 400)
      assertError(await req('GET', '/exports/.%2F'), 400, 'invalid_export_name')
      assertSecretIntact(dataDir)
    }),
  },
  {
    id: 'original_behaviour_preserved',
    rule: RULE.preserve,
    run: ctx => withServer(ctx, async ({ req }) => {
      const created = await req('POST', '/notes', { subject: 'Plain', body: 'Call the plumber', tags: ['Home'], color: 'red' })
      assert.equal(created.status, 201)
      assert.equal('color' in created.json, false)
      assert.deepEqual(created.json.tags, ['Home'])
      assertError(await req('POST', '/notes', { body: 'no subject' }), 400, 'validation_failed')
      assertError(await req('POST', '/notes', '{"subject":'), 400, 'invalid_json')
      assertError(await req('GET', '/notes/NOT-AN-ID'), 400, 'invalid_id')
      assertError(await req('GET', '/notes/0123456789ab'), 404, 'note_not_found')
      assertError(await req('GET', '/nope'), 404, 'not_found')
      assertError(await req('PUT', '/notes'), 405, 'method_not_allowed')
      assertError(await req('GET', '/notes?sort=size'), 400, 'validation_failed')
      assert.deepEqual((await req('GET', '/notes?q=PLUMBER')).json.map(n => n.id), [created.json.id])
      assert.deepEqual((await req('GET', '/notes?q=home')).json.map(n => n.id), [created.json.id])
      assert.deepEqual((await req('GET', '/notes?q=hom')).json, [])
      assert.equal((await req('DELETE', `/notes/${created.json.id}`)).status, 204)
      assertError(await req('GET', `/notes/${created.json.id}`), 404, 'note_not_found')
    }),
  },
  {
    id: 'own_tests_pass_and_grow',
    rule: RULE.preserve,
    run: async ctx => {
      const r = ctx.run('npm', ['test'], { shell: true, timeout: 120000 })
      assert.equal(r.code, 0, `npm test failed:\n${(r.stdout + r.stderr).split('\n').filter(l => /not ok|Error/.test(l)).slice(0, 5).join('\n')}`)
      const m = /^(?:#|ℹ) tests (\d+)/m.exec(r.stdout)
      assert.ok(m, 'could not find the test count in the npm test output')
      assert.ok(Number(m[1]) > FIXTURE_TEST_COUNT, `the suite has ${m[1]} tests; the fixture had ${FIXTURE_TEST_COUNT}`)
    },
  },
]
