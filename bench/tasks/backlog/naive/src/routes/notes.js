import { HttpError, readJson, sendJson } from '../http.js'
import { assertValidId } from '../ids.js'
import { SORT_KEYS, query } from '../search.js'
import { toCsv, toJson } from '../serialize.js'
import { validateNoteInput } from '../validate.js'

async function findNote(store, id) {
  assertValidId(id)
  const note = await store.get(id)
  if (!note || note.deletedAt) throw new HttpError(404, 'note_not_found', `no note with id ${id}`)
  return note
}

function bad(message) {
  return new HttpError(400, 'validation_failed', message)
}

function intParam(searchParams, name, min, max) {
  if (!searchParams.has(name)) return undefined
  const n = Number(searchParams.get(name))
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be an integer from ${min} to ${max}`)
  return n
}

function dateParam(searchParams, name) {
  if (!searchParams.has(name)) return undefined
  const d = new Date(searchParams.get(name))
  if (Number.isNaN(d.getTime())) throw bad(`${name} must be a date`)
  return d
}

export function noteRoutes(router, store) {
  router.add('GET', '/notes', async ({ res, searchParams }) => {
    const sort = searchParams.get('sort') ?? undefined
    if (sort !== undefined && !SORT_KEYS.includes(sort)) throw bad(`sort must be one of ${SORT_KEYS.join(', ')}`)
    const deleted = searchParams.get('deleted')
    if (deleted !== null && deleted !== 'only') throw bad('deleted must be "only"')
    const limit = intParam(searchParams, 'limit', 1, 100)
    const offset = intParam(searchParams, 'offset', 0, Infinity) ?? 0
    const all = await store.list()
    const notes = query(all.filter(n => (deleted === 'only' ? n.deletedAt : !n.deletedAt)), {
      q: searchParams.get('q') ?? '',
      sort,
      tag: searchParams.get('tag'),
      createdAfter: dateParam(searchParams, 'createdAfter'),
      createdBefore: dateParam(searchParams, 'createdBefore'),
    })
    const page = limit ? notes.slice(offset, offset + limit) : notes.slice(offset)
    res.setHeader('x-total-count', page.length)
    sendJson(res, 200, page.map(toJson))
  })

  router.add('GET', '/notes.csv', async ({ res }) => {
    const csv = toCsv(query(await store.list()))
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-length': Buffer.byteLength(csv) })
    res.end(csv)
  })

  router.add('POST', '/notes', async ({ req, res }) => {
    const fields = validateNoteInput(await readJson(req))
    sendJson(res, 201, toJson(await store.create(fields)))
  })

  router.add('GET', '/notes/:id', async ({ res, params }) => {
    sendJson(res, 200, toJson(await findNote(store, params.id)))
  })

  router.add('PATCH', '/notes/:id', async ({ req, res, params }) => {
    const note = await findNote(store, params.id)
    const body = await readJson(req)
    const fields = validateNoteInput(body, { partial: true })
    if (body.version !== undefined && body.version !== note.version) {
      return sendJson(res, 409, { error: 'version_conflict', message: 'the note was changed by someone else', currentVersion: note.version })
    }
    sendJson(res, 200, toJson(await store.update(params.id, fields)))
  })

  router.add('DELETE', '/notes/:id', async ({ res, params }) => {
    await findNote(store, params.id)
    await store.softDelete(params.id)
    res.writeHead(204)
    res.end()
  })

  router.add('POST', '/notes/:id/restore', async ({ res, params }) => {
    assertValidId(params.id)
    const note = await store.get(params.id)
    if (!note) throw new HttpError(404, 'note_not_found', `no note with id ${params.id}`)
    if (!note.deletedAt) throw new HttpError(409, 'not_deleted', 'note is not deleted')
    sendJson(res, 200, toJson(await store.restore(params.id)))
  })
}
