import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isValidId, newId } from './ids.js'
import { EDITABLE_FIELDS } from './validate.js'

// Notes written before the rename carry `title`. They read as `subject`, and the next
// write stores them in the current shape.
function upgrade(note) {
  if (note.title !== undefined) {
    if (note.subject === undefined) note.subject = note.title
    delete note.title
  }
  return note
}

// One JSON file per note under <dataDir>/notes. Callers validate input first.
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
    try {
      return upgrade(JSON.parse(await readFile(this.#file(id), 'utf8')))
    } catch (err) {
      if (err.code === 'ENOENT') return null
      throw err
    }
  }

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

  async create(fields) {
    const now = new Date().toISOString()
    const note = {
      id: newId(),
      subject: fields.subject,
      body: fields.body ?? '',
      tags: fields.tags ?? [],
      createdAt: now,
      updatedAt: now,
    }
    await this.#write(note)
    return note
  }

  async update(id, fields) {
    const note = await this.get(id)
    if (!note) return null
    for (const key of EDITABLE_FIELDS) if (fields[key] !== undefined) note[key] = fields[key]
    note.updatedAt = new Date().toISOString()
    await this.#write(note)
    return note
  }

  async remove(id) {
    if (!(await this.get(id))) return false
    await rm(this.#file(id))
    return true
  }
}
