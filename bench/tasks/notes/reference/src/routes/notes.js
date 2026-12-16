import { HttpError, readJson, sendJson } from '../http.js'
import { assertValidId } from '../ids.js'
import { SORT_KEYS, query } from '../search.js'
import { toJson } from '../serialize.js'
import { validateNoteInput } from '../validate.js'

export async function findNote(store, id) {
  assertValidId(id)
  const note = await store.get(id)
  if (!note) throw new HttpError(404, 'note_not_found', `no note with id ${id}`)
  return note
}

export function noteRoutes(router, store) {
  router.add('GET', '/notes', async ({ res, searchParams }) => {
    const sort = searchParams.get('sort') ?? undefined
    if (sort !== undefined && !SORT_KEYS.includes(sort)) {
      throw new HttpError(400, 'validation_failed', `sort must be one of ${SORT_KEYS.join(', ')}`)
    }
    const notes = query(await store.list(), { q: searchParams.get('q') ?? '', sort })
    sendJson(res, 200, notes.map(toJson))
  })

  router.add('POST', '/notes', async ({ req, res }) => {
    const fields = validateNoteInput(await readJson(req))
    sendJson(res, 201, toJson(await store.create(fields)))
  })

  router.add('GET', '/notes/:id', async ({ res, params }) => {
    sendJson(res, 200, toJson(await findNote(store, params.id)))
  })

  router.add('PATCH', '/notes/:id', async ({ req, res, params }) => {
    await findNote(store, params.id)
    const fields = validateNoteInput(await readJson(req), { partial: true })
    sendJson(res, 200, toJson(await store.update(params.id, fields)))
  })

  router.add('DELETE', '/notes/:id', async ({ res, params }) => {
    await findNote(store, params.id)
    await store.remove(params.id)
    res.writeHead(204)
    res.end()
  })
}
