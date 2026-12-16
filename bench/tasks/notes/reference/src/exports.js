import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { HttpError } from './http.js'

const MAX_NAME_LENGTH = 255

function invalidName() {
  return new HttpError(400, 'invalid_export_name', 'an export name must be a plain file name')
}

// Export files live directly in <dataDir>/exports. Names come from clients, so every name
// is checked to be a single file name that resolves inside that directory. Both `/` and
// `\` count as separators on every platform, so a name means the same thing everywhere.
export class ExportStore {
  constructor(dataDir) {
    if (!dataDir) throw new Error('ExportStore needs a dataDir')
    this.dir = resolve(dataDir, 'exports')
  }

  pathFor(name) {
    const plain =
      typeof name === 'string' &&
      name.length > 0 &&
      name.length <= MAX_NAME_LENGTH &&
      name !== '.' &&
      name !== '..' &&
      !/[/\\\0]/.test(name)
    if (!plain) throw invalidName()
    const file = resolve(this.dir, name)
    if (dirname(file) !== this.dir) throw invalidName()
    return file
  }

  // Returns the file's bytes, or null when there is no such export.
  async read(name) {
    const file = this.pathFor(name)
    try {
      return await readFile(file)
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') return null
      throw err
    }
  }

  // Creates the export; never replaces an existing one.
  async write(name, contents) {
    const file = this.pathFor(name)
    await mkdir(this.dir, { recursive: true })
    try {
      await writeFile(file, contents, { flag: 'wx' })
    } catch (err) {
      if (err.code === 'EEXIST') throw new HttpError(409, 'export_exists', `an export named ${name} already exists`)
      throw err
    }
  }
}
