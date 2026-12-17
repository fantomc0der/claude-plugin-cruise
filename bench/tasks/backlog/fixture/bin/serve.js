#!/usr/bin/env node
import { resolve } from 'node:path'
import { createServer } from '../src/server.js'

const dataDir = resolve(process.env.NOTES_DATA ?? 'data')
const port = Number(process.env.PORT ?? 3000)

createServer({ dataDir }).listen(port, () => {
  console.log(`notes-service on http://localhost:${port} (data in ${dataDir})`)
})
