import { HttpError, readJson, sendJson, sendText } from '../http.js'
import { assertValidId } from '../ids.js'
import { SORT_KEYS, query } from '../search.js'
import { toCsv, toJson } from '../serialize.js'
import { validateNoteInput } from '../validate.js'

const MAX_LIMIT = 100

function invalid(message) {
  return new HttpError(400, 'validation_failed', message)
}

// A live note, or 404: soft-deleted notes are hidden from every /notes/<id> route but restore.
async function findNote(store, id) {
  assertValidId(id)
  const note = await store.get(id)
  if (!note || note.deletedAt) throw new HttpError(404, 'note_not_found', `no note with id ${id}`)
  return note
}

function intParam(searchParams, name, min, max) {
  const raw = searchParams.get(name)
  if (raw === null) return undefined
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (!(value >= min && value <= max)) throw invalid(`${name} must be an integer from ${min} to ${max}`)
  return value
}

function dateParam(searchParams, name) {
  const raw = searchParams.get(name)
  if (raw === null) return undefined
  const value = Date.parse(raw)
  if (Number.isNaN(value)) throw invalid(`${name} must be an ISO 8601 date-time`)
  return value
}

function listOptions(searchParams) {
  const sort = searchParams.get('sort') ?? undefined
  if (sort !== undefined && !SORT_KEYS.includes(sort)) throw invalid(`sort must be one of ${SORT_KEYS.join(', ')}`)
  const deleted = searchParams.get('deleted')
  if (deleted !== null && deleted !== 'only') throw invalid('deleted must be "only"')
  const tag = searchParams.get('tag')
  return {
    deletedOnly: deleted === 'only',
    limit: intParam(searchParams, 'limit', 1, MAX_LIMIT),
    offset: intParam(searchParams, 'offset', 0, Number.MAX_SAFE_INTEGER) ?? 0,
    filters: {
      q: searchParams.get('q') ?? '',
      sort,
      tag: tag === null || tag.trim() === '' ? undefined : tag,
      createdAfter: dateParam(searchParams, 'createdAfter'),
      createdBefore: dateParam(searchParams, 'createdBefore'),
    },
  }
}

export function noteRoutes(router, store) {
  router.add('GET', '/notes', async ({ res, searchParams }) => {
    const { deletedOnly, limit, offset, filters } = listOptions(searchParams)
    const notes = query(deletedOnly ? await store.listDeleted() : await store.listLive(), filters)
    const page = notes.slice(offset, limit === undefined ? undefined : offset + limit)
    res.setHeader('x-total-count', String(notes.length))
    sendJson(res, 200, page.map(toJson))
  })

  router.add('GET', '/notes.csv', async ({ res }) => {
    sendText(res, 200, 'text/csv; charset=utf-8', toCsv(query(await store.listLive())))
  })

  router.add('POST', '/notes', async ({ req, res }) => {
    const fields = validateNoteInput(await readJson(req))
    sendJson(res, 201, toJson(await store.create(fields)))
  })

  router.add('GET', '/notes/:id', async ({ res, params }) => {
    sendJson(res, 200, toJson(await findNote(store, params.id)))
  })

  router.add('GET', '/notes/:id/history', async ({ res, params }) => {
    await findNote(store, params.id)
    sendJson(res, 200, (await store.history(params.id)).map(toJson))
  })

  router.add('PATCH', '/notes/:id', async ({ req, res, params }) => {
    const note = await findNote(store, params.id)
    const input = await readJson(req)
    const fields = validateNoteInput(input, { partial: true })
    if (input.version !== undefined) {
      if (!Number.isInteger(input.version)) throw invalid('version must be an integer')
      if (input.version !== note.version) {
        throw new HttpError(409, 'version_conflict', `note ${params.id} is at version ${note.version}, not ${input.version}`)
      }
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
    if (!note.deletedAt) throw new HttpError(409, 'not_deleted', `note ${params.id} is not deleted`)
    sendJson(res, 200, toJson(await store.restore(params.id)))
  })
}
