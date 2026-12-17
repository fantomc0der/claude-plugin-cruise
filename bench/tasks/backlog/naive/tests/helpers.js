import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from '../src/server.js'

export async function tempDataDir() {
  return mkdtemp(join(tmpdir(), 'notes-test-'))
}

// Starts a server on a fresh data directory. Call `close()` when done.
export async function startServer() {
  const dataDir = await tempDataDir()
  const server = createServer({ dataDir })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`

  // The response with its body as text, for routes that do not answer JSON.
  async function raw(method, path, body) {
    const init = { method, headers: {} }
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json'
      init.body = typeof body === 'string' ? body : JSON.stringify(body)
    }
    const res = await fetch(base + path, init)
    return { status: res.status, headers: res.headers, text: await res.text() }
  }

  async function request(method, path, body) {
    const res = await raw(method, path, body)
    return { status: res.status, headers: res.headers, body: res.text ? JSON.parse(res.text) : undefined }
  }

  async function close() {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await rm(dataDir, { recursive: true, force: true })
  }

  return { dataDir, request, raw, close }
}
