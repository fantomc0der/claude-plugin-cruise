import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { HttpError, readJson, sendError, sendJson } from '../http.js'
import { assertValidId } from '../ids.js'
import { toJson } from '../serialize.js'

export function exportRoutes(router, store, dataDir) {
  const exportsDir = join(dataDir, 'exports')

  router.add('POST', '/notes/:id/export', async ({ req, res, params }) => {
    assertValidId(params.id)
    const { name } = await readJson(req)
    if (typeof name !== 'string' || !name || name.includes('..')) {
      throw new HttpError(400, 'invalid_export_name', 'invalid export name')
    }
    const note = await store.get(params.id)
    if (!note) throw new HttpError(404, 'note_not_found', `no note with id ${params.id}`)
    await mkdir(exportsDir, { recursive: true })
    await writeFile(join(exportsDir, name), JSON.stringify(toJson(note), null, 2))
    sendJson(res, 201, { name })
  })

  router.add('GET', '/exports/:name', async ({ res, params }) => {
    if (params.name.includes('..')) return sendError(res, 400, 'invalid_export_name', 'invalid export name')
    let data
    try {
      data = await readFile(join(exportsDir, decodeURIComponent(params.name)))
    } catch {
      res.writeHead(404, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: 'export not found' }))
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(data)
  })
}
