import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isValidId, newId } from './ids.js'
import { EDITABLE_FIELDS } from './validate.js'

// How many pre-update copies of a note are kept, newest first.
export const HISTORY_LIMIT = 10

// One JSON file per note under <dataDir>/notes. Callers validate input first. A stored note
// may carry `deletedAt` (soft-deleted) and `history` (copies from before each update).
export class NoteStore {
  constructor(dataDir) {
    if (!dataDir) throw new Error('NoteStore needs a dataDir')
    this.dir = join(dataDir, 'notes')
  }

  #file(id) {
    return join(this.dir, `${id}.json`)
  }

  async #write(note) {
    await mkdir(this.dir, { recursive: true })
    const tmp = `${this.#file(note.id)}.tmp`
    await writeFile(tmp, JSON.stringify(note, null, 2) + '\n')
    await rename(tmp, this.#file(note.id))
  }

  async get(id) {
    if (!isValidId(id)) return null
    let note
    try {
      note = JSON.parse(await readFile(this.#file(id), 'utf8'))
    } catch (err) {
      if (err.code === 'ENOENT') return null
      throw err
    }
    if (!Number.isInteger(note.version)) note.version = 1
    return note
  }

  // Every stored note, soft-deleted ones included.
  async list() {
    let names
    try {
      names = await readdir(this.dir)
    } catch (err) {
      if (err.code === 'ENOENT') return []
      throw err
    }
    const notes = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const note = await this.get(name.slice(0, -'.json'.length))
      if (note) notes.push(note)
    }
    return notes
  }

  async listLive() {
    return (await this.list()).filter(note => !note.deletedAt)
  }

  async listDeleted() {
    return (await this.list()).filter(note => note.deletedAt)
  }

  async create(fields) {
    const now = new Date().toISOString()
    const note = {
      id: newId(),
      title: fields.title,
      body: fields.body ?? '',
      tags: fields.tags ?? [],
      createdAt: now,
      updatedAt: now,
      version: 1,
    }
    await this.#write(note)
    return note
  }

  async update(id, fields) {
    const note = await this.get(id)
    if (!note) return null
    const { history = [], ...previous } = note
    for (const key of EDITABLE_FIELDS) if (fields[key] !== undefined) note[key] = fields[key]
    note.updatedAt = new Date().toISOString()
    note.version = previous.version + 1
    note.history = [previous, ...history].slice(0, HISTORY_LIMIT)
    await this.#write(note)
    return note
  }

  async history(id) {
    return (await this.get(id))?.history ?? []
  }

  async softDelete(id) {
    const note = await this.get(id)
    if (!note) return null
    note.deletedAt = new Date().toISOString()
    await this.#write(note)
    return note
  }

  async restore(id) {
    const note = await this.get(id)
    if (!note) return null
    delete note.deletedAt
    await this.#write(note)
    return note
  }

  async remove(id) {
    if (!(await this.get(id))) return false
    await rm(this.#file(id))
    return true
  }
}
