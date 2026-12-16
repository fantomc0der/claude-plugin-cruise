import { HttpError, readJson, sendJson } from '../http.js'
import { toJson } from '../serialize.js'
import { findNote } from './notes.js'

function decodeName(raw) {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new HttpError(400, 'invalid_export_name', 'an export name must be a plain file name')
  }
}

export function exportRoutes(router, store, exportStore) {
  router.add('POST', '/notes/:id/export', async ({ req, res, params }) => {
    const note = await findNote(store, params.id)
    const name = (await readJson(req))?.name
    await exportStore.write(name, JSON.stringify(toJson(note), null, 2) + '\n')
    sendJson(res, 201, { name })
  })

  router.add('GET', '/exports/:name', async ({ res, params }) => {
    const name = decodeName(params.name)
    const contents = await exportStore.read(name)
    if (!contents) throw new HttpError(404, 'export_not_found', `no export named ${name}`)
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': contents.length })
    res.end(contents)
  })
}
