import http from 'node:http'
import { ExportStore } from './exports.js'
import { HttpError, sendError } from './http.js'
import { createRouter } from './router.js'
import { exportRoutes } from './routes/exports.js'
import { noteRoutes } from './routes/notes.js'
import { NoteStore } from './store.js'

// Returns an unstarted http.Server; the caller decides where it listens.
export function createServer({ dataDir } = {}) {
  if (!dataDir) throw new Error('createServer needs a dataDir')
  const store = new NoteStore(dataDir)
  const router = createRouter()
  noteRoutes(router, store)
  exportRoutes(router, store, new ExportStore(dataDir))

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const found = router.match(req.method, url.pathname)
      if (!found) throw new HttpError(404, 'not_found', `no route for ${url.pathname}`)
      if (found.allowed) {
        res.setHeader('allow', found.allowed.join(', '))
        throw new HttpError(405, 'method_not_allowed', `${req.method} is not allowed here`)
      }
      await found.handler({ req, res, params: found.params, searchParams: url.searchParams })
    } catch (err) {
      if (res.headersSent) return res.destroy()
      if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message)
      sendError(res, 500, 'internal', 'internal error')
    }
  })
}
