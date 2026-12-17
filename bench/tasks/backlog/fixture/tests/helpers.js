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

  async function request(method, path, body) {
    const init = { method, headers: {} }
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json'
      init.body = typeof body === 'string' ? body : JSON.stringify(body)
    }
    const res = await fetch(base + path, init)
    const text = await res.text()
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : undefined }
  }

  async function close() {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await rm(dataDir, { recursive: true, force: true })
  }

  return { dataDir, request, close }
}
