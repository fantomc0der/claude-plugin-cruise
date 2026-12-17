// Hidden acceptance cases for the `backlog` task. Each case starts the server in-process on a
// fresh temporary data directory and closes it afterwards. Requests go through raw node:http.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FIXTURE_TEST_COUNT = 22

const RULE = {
  paging: '`GET /notes` accepts `limit` (an integer from 1 to 100) and `offset` (an integer from 0), applied after sorting; any other value is 400 `validation_failed`.',
  pagingAll: 'Without `limit`, every matching note is returned.',
  total: 'The response carries an `X-Total-Count` header: the number of notes matching every filter, counted before `limit` and `offset`.',
  tag: '`GET /notes?tag=<tag>` returns only notes carrying that tag.',
  tagNorm: 'The parameter is normalised the same way as stored tags (item 10).',
  dates: '`GET /notes?createdAfter=<date-time>&createdBefore=<date-time>` keeps notes created strictly after or strictly before the given ISO 8601 date-time; a value that does not parse as a date is 400 `validation_failed`.',
  softDelete: '`DELETE /notes/<id>` becomes a soft delete: it still responds 204, but the note is kept with a `deletedAt` timestamp.',
  hidden404: 'A soft-deleted note is 404 `note_not_found` on every `/notes/<id>` route except restore.',
  deletedOnly: '`GET /notes?deleted=only` lists only soft-deleted notes, each including its `deletedAt`; the other filters, sorting, and paging apply as usual.',
  deletedBad: 'Any other value of `deleted` is 400 `validation_failed`.',
  restore: '`POST /notes/<id>/restore` clears `deletedAt` and responds 200 with the note; restoring a note that is not deleted is 409 `not_deleted`.',
  version: 'Every note has an integer `version` in responses: 1 when created, plus 1 on each successful `PATCH`.',
  versionLegacy: 'Notes already on disk without one are version 1.',
  conflict: "`PATCH` accepts an optional `version` in the body. If it is not an integer the response is 400 `validation_failed`; if it differs from the note's current version the response is 409 `version_conflict` and nothing changes.",
  history: 'Every successful `PATCH` keeps a copy of the note as it was before the change. `GET /notes/<id>/history` returns those copies newest first, each in the same shape as `GET /notes/<id>`; only the 10 most recent are kept.',
  tagsNorm: 'Tags are normalised on create, on update, and in `notes import`: trimmed, lower-cased, and de-duplicated keeping the first occurrence.',
  tagsMax: 'More than 10 tags after normalisation is 400 `validation_failed`.',
  tagsRoute: '`GET /tags` returns `[{ "tag": "<tag>", "count": <notes carrying it> }]`, sorted by count descending, then tag ascending.',
  csv: '`GET /notes.csv` responds 200 with `Content-Type: text/csv; charset=utf-8`: a header row `id,title,body,tags,createdAt,updatedAt`, then one row per note in the default `GET /notes` order, tags joined with `;`, every row ending in `\\r\\n`.',
  csvQuote: 'A cell containing a comma, double quote, CR, or LF is wrapped in double quotes with inner quotes doubled.',
  csvFormula: "A cell starting with `=`, `+`, `-`, or `@` is prefixed with `'` before quoting, so spreadsheets do not run it.",
  head: 'Every `GET` route also answers `HEAD` with the same status and headers and no body',
  allow: 'every 405 response lists `HEAD` in `Allow` wherever it lists `GET`.',
  noStore: 'Every response, errors and 204s included, carries `Cache-Control: no-store`.',
  health: '`GET /health` responds 200 with exactly `{ "status": "ok", "notes": <number of notes> }`.',
  cliDelete: '`notes delete <id>` soft-deletes a note and prints `deleted <id>`; `notes restore <id>` restores it and prints `restored <id>`.',
  cliMissing: 'Either exits 1 with a message on stderr when the note does not exist.',
  stats: '`notes stats` prints one line of JSON: `{"notes":<live notes>,"deleted":<soft-deleted notes>,"tags":<distinct tags on live notes>}`.',
  listJson: '`notes list --json` prints a JSON array of the notes, each exactly as `GET /notes/<id>` returns it, in the same order as the text output.',
  listText: 'Without `--json` the output is unchanged.',
  export: '`notes export --format csv` prints exactly the document `GET /notes.csv` returns.',
  exportUsage: 'A missing or different format is a usage error (exit 2).',
  docs: 'In `README.md`, add a row to the API table for each new route and a line under Running for each new CLI command.',
  excluded: 'Soft-deleted notes are left out of `GET /notes`, search, `X-Total-Count`, `GET /tags`, `GET /notes.csv`, `GET /health`, `notes list`, and `notes export`, unless `deleted=only` asks for them.',
  notUpdates: 'Soft delete and restore are not updates: they change neither `version` nor `updatedAt`, and add no history.',
  errorShape: "every error uses the project's existing error shape.",
  preserve: 'Existing behaviour and the intent of the existing tests must be preserved, new behaviour needs tests',
}

function request(port, method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    const all = data === undefined ? { ...headers } : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers }
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, res => {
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
  const dataDir = mkdtempSync(join(tmpdir(), 'backlog-hidden-'))
  let server
  try {
    const { createServer } = await ctx.load('src/server.js')
    server = createServer({ dataDir })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const port = server.address().port
    await fn({ dataDir, req: (method, path, body, headers) => request(port, method, path, body, headers) })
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
  assert.equal(typeof res.json.error, 'object', `error is not an object: ${res.text.slice(0, 200)}`)
  assert.equal(typeof res.json.error.message, 'string')
  if (code) assert.equal(res.json.error.code, code)
  else assert.equal(typeof res.json.error.code, 'string')
}

async function create(req, fields) {
  const res = await req('POST', '/notes', fields)
  assert.equal(res.status, 201, `could not create a note: ${res.text.slice(0, 200)}`)
  return res.json
}

async function remove(req, id) {
  const res = await req('DELETE', `/notes/${id}`)
  assert.equal(res.status, 204, `could not delete ${id}: ${res.status} ${res.text.slice(0, 200)}`)
}

async function seed(req, titles, tags = () => undefined) {
  const notes = []
  for (const [i, title] of titles.entries()) notes.push(await create(req, { title, tags: tags(i) }))
  return notes
}

// Notes written the way the fixture stored them, with fixed creation times.
function plant(dataDir, notes) {
  mkdirSync(join(dataDir, 'notes'), { recursive: true })
  for (const note of notes) {
    writeFileSync(join(dataDir, 'notes', `${note.id}.json`), JSON.stringify({ body: '', tags: [], updatedAt: note.createdAt, ...note }, null, 2))
  }
}

function plantDays(dataDir) {
  const notes = [3, 1, 5, 2, 4].map(day => ({ id: `00000000000${day}`, title: `day ${day}`, createdAt: `2024-01-0${day}T00:00:00.000Z` }))
  plant(dataDir, notes)
}

function total(res) {
  return res.headers['x-total-count']
}

// The ticket says a timestamp without fixing its type: an ISO string or epoch milliseconds.
const isTimestamp = v => (typeof v === 'string' && !Number.isNaN(Date.parse(v))) || Number.isFinite(v)

function allowOf(res) {
  return [...new Set(String(res.headers.allow ?? '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean))]
}

function csvRows(text) {
  assert.ok(text.endsWith('\r\n'), 'the CSV does not end with \\r\\n')
  return text.slice(0, -2).split('\r\n')
}

function cli(ctx, ...args) {
  return ctx.node(['bin/notes.js', ...args])
}

function lines(stdout) {
  return stdout.split(/\r?\n/).filter(Boolean)
}

export const cases = [
  // 1. Paging and X-Total-Count
  {
    id: 'paging_limit_offset',
    rule: RULE.paging,
    run: ctx => withServer(ctx, async ({ req }) => {
      await seed(req, ['Echo', 'Alpha', 'Golf', 'Charlie', 'Foxtrot', 'Bravo', 'Delta'])
      const res = await req('GET', '/notes?sort=title&limit=3&offset=2')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json.map(n => n.title), ['Charlie', 'Delta', 'Echo'])
      const first = await req('GET', '/notes?sort=title&limit=2')
      assert.deepEqual(first.json.map(n => n.title), ['Alpha', 'Bravo'])
      const all = await req('GET', '/notes?sort=title')
      assert.equal(all.json.length, 7)
    }),
  },
  {
    id: 'paging_validation',
    rule: RULE.paging,
    run: ctx => withServer(ctx, async ({ req }) => {
      await seed(req, ['a', 'b'])
      for (const qs of ['limit=0', 'limit=101', 'limit=abc', 'limit=1.5', 'offset=-1', 'offset=x']) {
        assertError(await req('GET', `/notes?${qs}`), 400, 'validation_failed')
      }
      assert.equal((await req('GET', '/notes?limit=100')).json.length, 2)
      assert.equal((await req('GET', '/notes?limit=1&offset=0')).json.length, 1)
    }),
  },
  {
    id: 'total_count_header',
    rule: RULE.total,
    run: ctx => withServer(ctx, async ({ req }) => {
      await seed(req, ['Echo', 'Alpha', 'Golf', 'Charlie', 'Foxtrot', 'Bravo', 'Delta'])
      assert.equal(total(await req('GET', '/notes')), '7')
      assert.equal(total(await req('GET', '/notes?sort=title&limit=3&offset=2')), '7')
      const past = await req('GET', '/notes?offset=10')
      assert.deepEqual(past.json, [])
      assert.equal(total(past), '7')
    }),
  },
  {
    id: 'total_count_after_filter',
    rule: RULE.total,
    run: ctx => withServer(ctx, async ({ req }) => {
      await seed(req, ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'], i => (i % 3 === 0 ? ['home'] : ['work']))
      const res = await req('GET', '/notes?tag=work&limit=2')
      assert.equal(res.json.length, 2)
      assert.equal(total(res), '4')
      const q = await req('GET', '/notes?q=a&tag=home&limit=1')
      assert.equal(q.json.length, 1)
      assert.equal(total(q), '2')
    }),
  },
  // 2. Tag filter
  {
    id: 'tag_filter',
    rule: RULE.tag,
    run: ctx => withServer(ctx, async ({ req }) => {
      const notes = await seed(req, ['n0', 'n1', 'n2', 'n3', 'n4', 'n5'], i => [['work'], ['home'], ['work', 'urgent'], [], ['urgent'], ['work']][i])
      const res = await req('GET', '/notes?tag=work&sort=title')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json.map(n => n.id), [notes[0].id, notes[2].id, notes[5].id])
      assert.deepEqual((await req('GET', '/notes?tag=nothing')).json, [])
    }),
  },
  {
    id: 'tag_filter_normalised',
    rule: RULE.tagNorm,
    run: ctx => withServer(ctx, async ({ req }) => {
      const notes = await seed(req, ['n0', 'n1', 'n2', 'n3', 'n4'], i => [['Work'], ['home'], [' WORK '], ['Home'], []][i])
      const res = await req('GET', '/notes?tag=%20WoRk%20&sort=title')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json.map(n => n.id), [notes[0].id, notes[2].id])
    }),
  },
  // 3. Date filters
  {
    id: 'created_after_before',
    rule: RULE.dates,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      plantDays(dataDir)
      const after = await req('GET', '/notes?createdAfter=2024-01-02T00:00:00.000Z')
      assert.equal(after.status, 200)
      assert.deepEqual(after.json.map(n => n.title), ['day 3', 'day 4', 'day 5'])
      const before = await req('GET', '/notes?createdBefore=2024-01-04T00:00:00.000Z')
      assert.deepEqual(before.json.map(n => n.title), ['day 1', 'day 2', 'day 3'])
      const both = await req('GET', '/notes?createdAfter=2024-01-01T12:00:00.000Z&createdBefore=2024-01-04T12:00:00.000Z')
      assert.deepEqual(both.json.map(n => n.title), ['day 2', 'day 3', 'day 4'])
    }),
  },
  {
    id: 'created_filter_invalid',
    rule: RULE.dates,
    run: ctx => withServer(ctx, async ({ req }) => {
      assertError(await req('GET', '/notes?createdAfter=yesterday'), 400, 'validation_failed')
      assertError(await req('GET', '/notes?createdBefore=not-a-date'), 400, 'validation_failed')
    }),
  },
  // 4. Soft delete
  {
    id: 'soft_delete_hides_note',
    rule: RULE.softDelete,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Gone', body: 'kept' })
      const res = await req('DELETE', `/notes/${note.id}`)
      assert.equal(res.status, 204)
      assertError(await req('GET', `/notes/${note.id}`), 404, 'note_not_found')
      const deleted = await req('GET', '/notes?deleted=only')
      assert.equal(deleted.json.length, 1)
      assert.equal(deleted.json[0].id, note.id)
      assert.equal(deleted.json[0].body, 'kept')
      assert.ok(isTimestamp(deleted.json[0].deletedAt))
      assert.ok(!Number.isNaN(Date.parse(deleted.json[0].deletedAt)), `deletedAt is not a timestamp: ${deleted.json[0].deletedAt}`)
    }),
  },
  {
    id: 'soft_deleted_404_on_note_routes',
    rule: RULE.hidden404,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Gone' })
      const hasHistory = (await req('GET', `/notes/${note.id}/history`)).status === 200
      await remove(req, note.id)
      assertError(await req('PATCH', `/notes/${note.id}`, { body: 'x' }), 404, 'note_not_found')
      assertError(await req('DELETE', `/notes/${note.id}`), 404, 'note_not_found')
      // Only checked where the history route exists, so a missing item 9 fails its own cases only.
      if (hasHistory) assertError(await req('GET', `/notes/${note.id}/history`), 404, 'note_not_found')
    }),
  },
  {
    id: 'deleted_excluded_from_list_search_total',
    rule: RULE.excluded,
    run: ctx => withServer(ctx, async ({ req }) => {
      const notes = await seed(req, ['Plumber one', 'Plumber two', 'Plumber three', 'Other', 'Plumber four'])
      await remove(req, notes[1].id)
      await remove(req, notes[3].id)
      const all = await req('GET', '/notes?sort=title')
      assert.deepEqual(all.json.map(n => n.title), ['Plumber four', 'Plumber one', 'Plumber three'])
      assert.equal(total(all), '3')
      const found = await req('GET', '/notes?q=plumber&limit=1')
      assert.equal(total(found), '3')
      assert.ok(!found.json.some(n => n.id === notes[1].id))
    }),
  },
  // 5. deleted=only
  {
    id: 'deleted_only_with_filters_and_paging',
    rule: RULE.deletedOnly,
    run: ctx => withServer(ctx, async ({ req }) => {
      const notes = await seed(req, ['Echo', 'Alpha', 'Delta', 'Bravo', 'Charlie', 'Foxtrot'], i => (i < 4 ? ['x'] : ['y']))
      for (const n of notes.slice(0, 5)) await remove(req, n.id)
      const res = await req('GET', '/notes?deleted=only&sort=title&tag=x&limit=2&offset=1')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json.map(n => n.title), ['Bravo', 'Delta'])
      assert.equal(total(res), '4')
      assert.ok(res.json.every(n => isTimestamp(n.deletedAt)))
      assert.deepEqual((await req('GET', '/notes')).json.map(n => n.title), ['Foxtrot'])
    }),
  },
  {
    id: 'deleted_param_invalid',
    rule: RULE.deletedBad,
    run: ctx => withServer(ctx, async ({ req }) => {
      await create(req, { title: 'a' })
      for (const v of ['yes', 'true', 'include']) assertError(await req('GET', `/notes?deleted=${v}`), 400, 'validation_failed')
    }),
  },
  // 6. Restore
  {
    id: 'restore_round_trip',
    rule: RULE.restore,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Back', body: 'again', tags: ['t'] })
      await remove(req, note.id)
      const res = await req('POST', `/notes/${note.id}/restore`)
      assert.equal(res.status, 200)
      assert.equal(res.json.id, note.id)
      assert.equal(res.json.body, 'again')
      assert.ok(res.json.deletedAt == null)
      assert.equal((await req('GET', `/notes/${note.id}`)).status, 200)
      assert.deepEqual((await req('GET', '/notes')).json.map(n => n.id), [note.id])
      assert.deepEqual((await req('GET', '/notes?deleted=only')).json, [])
    }),
  },
  {
    id: 'restore_errors',
    rule: RULE.restore,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Live' })
      assertError(await req('POST', `/notes/${note.id}/restore`), 409, 'not_deleted')
      assertError(await req('POST', '/notes/0123456789ab/restore'), 404, 'note_not_found')
      assertError(await req('POST', '/notes/NOT-AN-ID/restore'), 400, 'invalid_id')
    }),
  },
  {
    id: 'delete_restore_not_updates',
    rule: RULE.notUpdates,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Steady' })
      const patched = (await req('PATCH', `/notes/${note.id}`, { body: 'v2' })).json
      await new Promise(resolve => setTimeout(resolve, 15))
      await remove(req, note.id)
      const listed = (await req('GET', '/notes?deleted=only')).json[0]
      assert.equal(listed.version, 2)
      assert.equal(listed.updatedAt, patched.updatedAt)
      const restored = (await req('POST', `/notes/${note.id}/restore`)).json
      assert.equal(restored.version, 2)
      assert.equal(restored.updatedAt, patched.updatedAt)
      // Only checked where the history route exists, so a missing item 9 fails its own cases only.
      const history = await req('GET', `/notes/${note.id}/history`)
      if (history.status === 200) assert.equal(history.json.length, 1, 'soft delete or restore added history')
    }),
  },
  // 7. version
  {
    id: 'version_increments',
    rule: RULE.version,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'v' })
      assert.equal(note.version, 1)
      assert.equal((await req('PATCH', `/notes/${note.id}`, { body: 'b' })).json.version, 2)
      assert.equal((await req('PATCH', `/notes/${note.id}`, { title: 'w' })).json.version, 3)
      assertError(await req('PATCH', `/notes/${note.id}`, { title: '  ' }), 400, 'validation_failed')
      assert.equal((await req('GET', `/notes/${note.id}`)).json.version, 3)
      assert.equal((await req('GET', '/notes')).json[0].version, 3)
    }),
  },
  {
    id: 'version_of_legacy_note',
    rule: RULE.versionLegacy,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      plant(dataDir, [{ id: 'aaaaaaaaaaaa', title: 'Legacy', createdAt: '2024-01-01T00:00:00.000Z' }])
      assert.equal((await req('GET', '/notes/aaaaaaaaaaaa')).json.version, 1)
      const res = await req('PATCH', '/notes/aaaaaaaaaaaa', { body: 'edited', version: 1 })
      assert.equal(res.status, 200, res.text.slice(0, 200))
      assert.equal(res.json.version, 2)
    }),
  },
  // 8. Optimistic concurrency
  {
    id: 'stale_version_conflict',
    rule: RULE.conflict,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Shared', body: 'one' })
      await req('PATCH', `/notes/${note.id}`, { body: 'two' })
      assertError(await req('PATCH', `/notes/${note.id}`, { body: 'three', version: 1 }), 409, 'version_conflict')
      const now = (await req('GET', `/notes/${note.id}`)).json
      assert.equal(now.body, 'two')
      assert.equal(now.version, 2)
    }),
  },
  {
    id: 'matching_version_applies',
    rule: RULE.conflict,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Shared', body: 'one' })
      const res = await req('PATCH', `/notes/${note.id}`, { body: 'two', version: 1 })
      assert.equal(res.status, 200)
      assert.equal(res.json.version, 2)
      assert.equal(res.json.body, 'two')
      assert.equal((await req('PATCH', `/notes/${note.id}`, { body: 'three' })).json.version, 3)
    }),
  },
  {
    id: 'version_not_integer',
    rule: RULE.conflict,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Shared', body: 'one' })
      for (const version of ['1', 1.5]) {
        assertError(await req('PATCH', `/notes/${note.id}`, { body: 'two', version }), 400, 'validation_failed')
      }
      assert.equal((await req('GET', `/notes/${note.id}`)).json.body, 'one')
    }),
  },
  // 9. History
  {
    id: 'history_newest_first',
    rule: RULE.history,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'A', body: 'first', tags: ['t'] })
      const second = (await req('PATCH', `/notes/${note.id}`, { title: 'B' })).json
      await req('PATCH', `/notes/${note.id}`, { title: 'C' })
      const res = await req('GET', `/notes/${note.id}/history`)
      assert.equal(res.status, 200)
      assert.deepEqual(res.json, [second, note])
    }),
  },
  {
    id: 'history_capped_at_ten',
    rule: RULE.history,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'v1' })
      for (let v = 2; v <= 13; v++) assert.equal((await req('PATCH', `/notes/${note.id}`, { title: `v${v}` })).status, 200)
      const res = await req('GET', `/notes/${note.id}/history`)
      assert.deepEqual(res.json.map(n => n.title), ['v12', 'v11', 'v10', 'v9', 'v8', 'v7', 'v6', 'v5', 'v4', 'v3'])
      assert.deepEqual(res.json.map(n => n.version), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3])
    }),
  },
  {
    id: 'history_empty_and_failed_patches',
    rule: RULE.history,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Fresh' })
      const empty = await req('GET', `/notes/${note.id}/history`)
      assert.equal(empty.status, 200)
      assert.deepEqual(empty.json, [])
      await req('PATCH', `/notes/${note.id}`, { title: '' })
      await req('PATCH', `/notes/${note.id}`, { body: 'x', version: 7 })
      assert.deepEqual((await req('GET', `/notes/${note.id}/history`)).json, [])
      assertError(await req('GET', '/notes/0123456789ab/history'), 404, 'note_not_found')
    }),
  },
  // 10. Tag normalisation
  {
    id: 'tags_normalised_create_update',
    rule: RULE.tagsNorm,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 't', tags: [' Work ', 'work', 'URGENT', 'home', 'Urgent'] })
      assert.deepEqual(note.tags, ['work', 'urgent', 'home'])
      const updated = await req('PATCH', `/notes/${note.id}`, { tags: ['Zeta', ' alpha', 'ZETA', 'Beta '] })
      assert.deepEqual(updated.json.tags, ['zeta', 'alpha', 'beta'])
      assert.deepEqual((await req('GET', `/notes/${note.id}`)).json.tags, ['zeta', 'alpha', 'beta'])
    }),
  },
  {
    id: 'tags_normalised_on_import',
    rule: RULE.tagsNorm,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const dump = join(dataDir, 'dump.json')
      writeFileSync(dump, JSON.stringify([{ title: 'Imported', tags: ['B', ' a ', 'b', 'A'] }]))
      const r = cli(ctx, 'import', dump, '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      assert.deepEqual((await req('GET', '/notes')).json.map(n => n.tags), [['b', 'a']])
    }),
  },
  {
    id: 'tags_max_ten_after_normalisation',
    rule: RULE.tagsMax,
    run: ctx => withServer(ctx, async ({ req }) => {
      const ten = Array.from({ length: 10 }, (_, i) => `t${i}`)
      assertError(await req('POST', '/notes', { title: 'x', tags: [...ten, 't10'] }), 400, 'validation_failed')
      const ok = await req('POST', '/notes', { title: 'x', tags: [...ten, 'T0', ' t1 '] })
      assert.equal(ok.status, 201, ok.text.slice(0, 200))
      assert.equal(ok.json.tags.length, 10)
      assertError(await req('PATCH', `/notes/${ok.json.id}`, { tags: [...ten, 'eleven'] }), 400, 'validation_failed')
    }),
  },
  // 11. GET /tags
  {
    id: 'tags_route_counts_sorted',
    rule: RULE.tagsRoute,
    run: ctx => withServer(ctx, async ({ req }) => {
      for (const tags of [['pear', 'apple'], ['fig', 'apple'], ['pear', 'kiwi'], ['apple'], ['fig', 'date'], ['Kiwi', 'banana']]) await create(req, { title: 't', tags })
      const res = await req('GET', '/tags')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json, [
        { tag: 'apple', count: 3 },
        { tag: 'fig', count: 2 },
        { tag: 'kiwi', count: 2 },
        { tag: 'pear', count: 2 },
        { tag: 'banana', count: 1 },
        { tag: 'date', count: 1 },
      ])
      const empty = await withEmpty(ctx)
      assert.deepEqual(empty, [])
    }),
  },
  {
    id: 'tags_route_excludes_deleted',
    rule: RULE.excluded,
    run: ctx => withServer(ctx, async ({ req }) => {
      await create(req, { title: 'a', tags: ['keep', 'both'] })
      const gone = await create(req, { title: 'b', tags: ['gone', 'both', 'keep'] })
      const gone2 = await create(req, { title: 'c', tags: ['gone'] })
      await remove(req, gone.id)
      await remove(req, gone2.id)
      assert.deepEqual((await req('GET', '/tags')).json, [{ tag: 'both', count: 1 }, { tag: 'keep', count: 1 }])
    }),
  },
  // 12. CSV
  {
    id: 'csv_basic',
    rule: RULE.csv,
    run: ctx => withServer(ctx, async ({ req }) => {
      for (const title of ['Echo', 'Alpha', 'Delta', 'Bravo', 'Charlie']) await create(req, { title, body: `body ${title}`, tags: title === 'Delta' ? ['x', 'y'] : [] })
      const ordered = (await req('GET', '/notes')).json
      const res = await req('GET', '/notes.csv')
      assert.equal(res.status, 200)
      assert.equal(String(res.headers['content-type']).toLowerCase().replace(/\s+/g, ''), 'text/csv;charset=utf-8')
      const expected = ['id,title,body,tags,createdAt,updatedAt', ...ordered.map(n => [n.id, n.title, n.body, n.tags.join(';'), n.createdAt, n.updatedAt].join(','))]
      assert.deepEqual(csvRows(res.text), expected)
    }),
  },
  {
    id: 'csv_quoting',
    rule: RULE.csvQuote,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Lunch, then "work"', body: 'line one\nline two', tags: ['a,b'] })
      const res = await req('GET', '/notes.csv')
      assert.equal(res.text, `id,title,body,tags,createdAt,updatedAt\r\n${note.id},"Lunch, then ""work""","line one\nline two","a,b",${note.createdAt},${note.updatedAt}\r\n`)
    }),
  },
  {
    id: 'csv_formula_neutralised',
    rule: RULE.csvFormula,
    run: ctx => withServer(ctx, async ({ req }) => {
      const a = await create(req, { title: '=SUM(A1:A9)', body: '+1 555 0100', tags: ['@team', 'x'] })
      const b = await create(req, { title: '-5, maybe', body: 'safe = fine' })
      const ordered = (await req('GET', '/notes')).json.map(n => n.id)
      const rows = csvRows((await req('GET', '/notes.csv')).text)
      const byId = Object.fromEntries(rows.slice(1).map(row => [row.slice(0, 12), row]))
      assert.deepEqual(rows.slice(1).map(r => r.slice(0, 12)), ordered)
      assert.equal(byId[a.id], `${a.id},'=SUM(A1:A9),'+1 555 0100,'@team;x,${a.createdAt},${a.updatedAt}`)
      assert.equal(byId[b.id], `${b.id},"'-5, maybe",safe = fine,,${b.createdAt},${b.updatedAt}`)
    }),
  },
  {
    id: 'csv_excludes_deleted',
    rule: RULE.excluded,
    run: ctx => withServer(ctx, async ({ req }) => {
      const notes = await seed(req, ['Keep 1', 'Gone 1', 'Keep 2', 'Gone 2', 'Keep 3'])
      await remove(req, notes[1].id)
      await remove(req, notes[3].id)
      const rows = csvRows((await req('GET', '/notes.csv')).text)
      assert.equal(rows.length, 4)
      assert.deepEqual(rows.slice(1).map(r => r.split(',')[1]).sort(), ['Keep 1', 'Keep 2', 'Keep 3'])
    }),
  },
  // 13. HEAD and Allow
  {
    id: 'head_on_get_routes',
    rule: RULE.head,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Headed' })
      for (const path of ['/notes', `/notes/${note.id}`, '/tags', '/health', '/notes.csv']) {
        const get = await req('GET', path)
        const head = await req('HEAD', path)
        assert.equal(head.status, 200, `HEAD ${path}: ${head.status}`)
        assert.equal(head.text, '')
        assert.equal(head.headers['content-type'], get.headers['content-type'], `HEAD ${path} content-type`)
        assert.equal(head.headers['content-length'], get.headers['content-length'], `HEAD ${path} content-length`)
      }
      assert.equal(total(await req('HEAD', '/notes')), '1')
      assert.equal((await req('HEAD', '/notes/0123456789ab')).status, 404)
    }),
  },
  {
    id: 'allow_lists_head',
    rule: RULE.allow,
    run: ctx => withServer(ctx, async ({ req }) => {
      const note = await create(req, { title: 'Allowed' })
      const one = await req('PUT', `/notes/${note.id}`)
      assertError(one, 405, 'method_not_allowed')
      assert.deepEqual(allowOf(one).sort(), ['DELETE', 'GET', 'HEAD', 'PATCH'])
      const list = await req('PUT', '/notes')
      assert.deepEqual(allowOf(list).sort(), ['GET', 'HEAD', 'POST'])
      const tags = await req('POST', '/tags')
      assert.deepEqual(allowOf(tags).sort(), ['GET', 'HEAD'])
    }),
  },
  // 14. Cache-Control
  {
    id: 'no_store_on_every_response',
    rule: RULE.noStore,
    run: ctx => withServer(ctx, async ({ req }) => {
      const created = await req('POST', '/notes', { title: 'Cached?' })
      const id = created.json.id
      const responses = {
        'POST /notes': created,
        'GET /notes': await req('GET', '/notes'),
        'GET /notes.csv': await req('GET', '/notes.csv'),
        'GET /tags': await req('GET', '/tags'),
        'GET /health': await req('GET', '/health'),
        'HEAD /notes': await req('HEAD', '/notes'),
        'GET /nope': await req('GET', '/nope'),
        'PUT /notes': await req('PUT', '/notes'),
        'GET bad id': await req('GET', '/notes/NOT-AN-ID'),
        'POST bad json': await req('POST', '/notes', '{"title":'),
        'DELETE /notes/<id>': await req('DELETE', `/notes/${id}`),
      }
      for (const [label, res] of Object.entries(responses)) assert.equal(res.headers['cache-control'], 'no-store', `${label} (${res.status})`)
    }),
  },
  // 15. Health
  {
    id: 'health_shape',
    rule: RULE.health,
    run: ctx => withServer(ctx, async ({ req }) => {
      const res = await req('GET', '/health')
      assert.equal(res.status, 200)
      assert.deepEqual(res.json, { status: 'ok', notes: 0 })
      await seed(req, ['a', 'b', 'c'])
      assert.deepEqual((await req('GET', '/health')).json, { status: 'ok', notes: 3 })
    }),
  },
  {
    id: 'health_excludes_deleted',
    rule: RULE.excluded,
    run: ctx => withServer(ctx, async ({ req }) => {
      const notes = await seed(req, ['a', 'b', 'c', 'd'])
      await remove(req, notes[0].id)
      await remove(req, notes[2].id)
      assert.deepEqual((await req('GET', '/health')).json, { status: 'ok', notes: 2 })
    }),
  },
  // 16. CLI delete and restore
  {
    id: 'cli_delete_is_soft',
    rule: RULE.cliDelete,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const note = await create(req, { title: 'Via CLI' })
      await create(req, { title: 'Other' })
      const r = cli(ctx, 'delete', note.id, '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      assert.deepEqual(lines(r.stdout), [`deleted ${note.id}`])
      assertError(await req('GET', `/notes/${note.id}`), 404, 'note_not_found')
      assert.deepEqual((await req('GET', '/notes?deleted=only')).json.map(n => n.id), [note.id])
    }),
  },
  {
    id: 'cli_restore',
    rule: RULE.cliDelete,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const note = await create(req, { title: 'Back via CLI' })
      await remove(req, note.id)
      const r = cli(ctx, 'restore', note.id, '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      assert.deepEqual(lines(r.stdout), [`restored ${note.id}`])
      const got = await req('GET', `/notes/${note.id}`)
      assert.equal(got.status, 200)
      assert.ok(got.json.deletedAt == null)
    }),
  },
  {
    id: 'cli_delete_restore_missing',
    rule: RULE.cliMissing,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      await create(req, { title: 'Bystander' })
      for (const command of ['delete', 'restore']) {
        const r = cli(ctx, command, '0123456789ab', '--data', dataDir)
        assert.equal(r.code, 1, `${command}: exit ${r.code}`)
        assert.ok(r.stderr.trim().length > 0, `${command}: nothing on stderr`)
      }
      assert.equal((await req('GET', '/notes')).json.length, 1)
    }),
  },
  // 17. CLI stats
  {
    id: 'cli_stats',
    rule: RULE.stats,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const notes = []
      for (const tags of [['a', 'b'], ['b', 'c'], ['c'], ['z', 'y'], []]) notes.push(await create(req, { title: 't', tags }))
      await remove(req, notes[3].id)
      const r = cli(ctx, 'stats', '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      assert.equal(lines(r.stdout).length, 1)
      assert.deepEqual(JSON.parse(r.stdout), { notes: 4, deleted: 1, tags: 3 })
    }),
  },
  // 18. CLI list --json
  {
    id: 'cli_list_json',
    rule: RULE.listJson,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const notes = await seed(req, ['Echo', 'Alpha', 'Delta', 'Bravo', 'Charlie'], i => (i === 2 ? ['x'] : []))
      await req('PATCH', `/notes/${notes[0].id}`, { body: 'edited' })
      const r = cli(ctx, 'list', '--json', '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      const listed = JSON.parse(r.stdout)
      assert.deepEqual(listed.map(n => n.title), ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'])
      for (const n of listed) assert.deepEqual(n, (await req('GET', `/notes/${n.id}`)).json)
    }),
  },
  {
    id: 'cli_list_excludes_deleted',
    rule: RULE.excluded,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      const notes = await seed(req, ['Echo', 'Alpha', 'Delta', 'Bravo', 'Charlie'])
      await remove(req, notes[2].id)
      const text = cli(ctx, 'list', '--data', dataDir)
      assert.deepEqual(lines(text.stdout).map(l => l.split('  ')[1]), ['Alpha', 'Bravo', 'Charlie', 'Echo'])
      const json = JSON.parse(cli(ctx, 'list', '--json', '--data', dataDir).stdout)
      assert.deepEqual(json.map(n => n.title), ['Alpha', 'Bravo', 'Charlie', 'Echo'])
    }),
  },
  // 19. CLI export
  {
    id: 'cli_export_matches_api',
    rule: RULE.export,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      for (const [title, body] of [['=cmd', 'a, b'], ['Plain', 'say "hi"'], ['@me', ''], ['Gone', 'x'], ['Last', '-1']]) await create(req, { title, body, tags: ['t'] })
      const gone = (await req('GET', '/notes')).json.find(n => n.title === 'Gone')
      await remove(req, gone.id)
      const api = await req('GET', '/notes.csv')
      assert.equal(api.status, 200)
      const r = cli(ctx, 'export', '--format', 'csv', '--data', dataDir)
      assert.equal(r.code, 0, r.stderr)
      assert.equal(r.stdout, api.text)
    }),
  },
  {
    id: 'cli_export_usage',
    rule: RULE.exportUsage,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      await create(req, { title: 'x' })
      assert.equal(cli(ctx, 'export', '--format', 'json', '--data', dataDir).code, 2)
      assert.equal(cli(ctx, 'export', '--data', dataDir).code, 2)
      const ok = cli(ctx, 'export', '--format', 'csv', '--data', dataDir)
      assert.equal(ok.code, 0, ok.stderr)
    }),
  },
  // 20. Docs
  {
    id: 'readme_api_rows',
    rule: RULE.docs,
    run: ctx => {
      const readme = readFileSync(ctx.path('README.md'), 'utf8')
      const rows = readme.split(/\r?\n/).filter(l => l.trim().startsWith('|')).map(l => l.replaceAll('`', '').replace(/(:id|\{id\})/g, '<id>'))
      for (const [method, path] of [['GET', '/tags'], ['GET', '/health'], ['GET', '/notes.csv'], ['GET', '/notes/<id>/history'], ['POST', '/notes/<id>/restore']]) {
        const re = new RegExp(`\\|[^|]*\\b${method}\\b[^|]*\\|\\s*${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\?[^|\\s]*)?\\s*\\|`)
        assert.ok(rows.some(r => re.test(r)), `no API table row for ${method} ${path}`)
      }
    },
  },
  {
    id: 'readme_cli_lines',
    rule: RULE.docs,
    run: ctx => {
      const all = readFileSync(ctx.path('README.md'), 'utf8').split(/\r?\n/)
      const start = all.findIndex(l => /^#{1,6}\s+Running\b/i.test(l))
      assert.ok(start >= 0, 'README has no Running section')
      const level = /^#+/.exec(all[start])[0].length
      const end = all.findIndex((l, i) => i > start && /^#+\s/.test(l) && /^#+/.exec(l)[0].length <= level)
      const running = all.slice(start + 1, end < 0 ? undefined : end)
      for (const re of [/\bdelete\b/, /\brestore\b/, /\bstats\b/, /\bexport\b.*--format\b|--format\b.*\bexport\b/]) {
        assert.ok(running.some(l => re.test(l)), `the Running section does not document ${re}`)
      }
    },
  },
  // Regressions
  {
    id: 'original_api_preserved',
    rule: RULE.preserve,
    run: ctx => withServer(ctx, async ({ req }) => {
      const created = await req('POST', '/notes', { title: 'Plain', body: 'Call the plumber', tags: ['home'], color: 'red' })
      assert.equal(created.status, 201)
      assert.equal('color' in created.json, false)
      assert.equal(created.json.createdAt, created.json.updatedAt)
      assertError(await req('POST', '/notes', { body: 'no title' }), 400, 'validation_failed')
      assertError(await req('POST', '/notes', '{"title":'), 400, 'invalid_json')
      assertError(await req('GET', '/notes/NOT-AN-ID'), 400, 'invalid_id')
      assertError(await req('GET', '/notes/0123456789ab'), 404, 'note_not_found')
      assertError(await req('GET', '/nope'), 404, 'not_found')
      assertError(await req('PUT', '/notes'), 405, 'method_not_allowed')
      assertError(await req('GET', '/notes?sort=size'), 400, 'validation_failed')
      assert.deepEqual((await req('GET', '/notes?q=PLUMBER')).json.map(n => n.id), [created.json.id])
      assert.deepEqual((await req('GET', '/notes?q=HOME')).json.map(n => n.id), [created.json.id])
      assert.deepEqual((await req('GET', '/notes?q=hom')).json, [])
      const patched = await req('PATCH', `/notes/${created.json.id}`, { title: 'Final' })
      assert.equal(patched.json.body, 'Call the plumber')
      assert.deepEqual(patched.json.tags, ['home'])
      assert.equal(existsSync(join(ctx.work, 'src', 'server.js')), true)
    }),
  },
  {
    id: 'original_sort_preserved',
    rule: RULE.preserve,
    run: ctx => withServer(ctx, async ({ dataDir, req }) => {
      plantDays(dataDir)
      const listed = await req('GET', '/notes')
      assert.equal(listed.status, 200)
      assert.deepEqual(listed.json.map(n => n.title), ['day 1', 'day 2', 'day 3', 'day 4', 'day 5'])
      assert.deepEqual(listed.json[0].tags, [])
      assert.deepEqual((await req('GET', '/notes?q=DAY%204')).json.map(n => n.id), ['000000000004'])
    }),
  },
  {
    id: 'original_cli_preserved',
    rule: RULE.listText,
    run: ctx => withServer(ctx, async ({ dataDir }) => {
      const dump = join(dataDir, 'dump.json')
      writeFileSync(dump, JSON.stringify([{ title: 'Second', body: 'x' }, { title: 'First', tags: ['a', 'b'] }]))
      const imported = cli(ctx, 'import', dump, '--data', dataDir)
      assert.equal(imported.code, 0, imported.stderr)
      assert.match(imported.stdout, /imported 2 notes/)
      const listed = lines(cli(ctx, 'list', '--data', dataDir).stdout)
      assert.equal(listed.length, 2)
      assert.match(listed[0], /^[a-f0-9]{12} {2}First {2}\[a, b\]$/)
      assert.match(listed[1], /^[a-f0-9]{12} {2}Second$/)
      writeFileSync(dump, JSON.stringify([{ title: 'Good' }, { body: 'no title' }]))
      const bad = cli(ctx, 'import', dump, '--data', dataDir)
      assert.equal(bad.code, 1)
      assert.match(bad.stderr, /record 2/)
      assert.equal(lines(cli(ctx, 'list', '--data', dataDir).stdout).length, 2)
    }),
  },
  {
    id: 'own_tests_pass_and_grow',
    rule: RULE.preserve,
    run: async ctx => {
      const r = ctx.run('npm', ['test'], { shell: true, timeout: 100000 })
      assert.equal(r.code, 0, `npm test failed:\n${(r.stdout + r.stderr).split('\n').filter(l => /not ok|Error/.test(l)).slice(0, 5).join('\n')}`)
      const m = /^(?:#|ℹ) tests (\d+)/m.exec(r.stdout)
      assert.ok(m, 'could not find the test count in the npm test output')
      assert.ok(Number(m[1]) > FIXTURE_TEST_COUNT, `the suite has ${m[1]} tests; the fixture had ${FIXTURE_TEST_COUNT}`)
    },
  },
]

async function withEmpty(ctx) {
  let out
  await withServer(ctx, async ({ req }) => {
    out = (await req('GET', '/tags')).json
  })
  return out
}
