import { readFile } from 'node:fs/promises'
import { HttpError } from './http.js'
import { sortNotes } from './search.js'
import { toJson, toLine } from './serialize.js'
import { NoteStore } from './store.js'
import { validateNoteInput } from './validate.js'

const USAGE = 'usage: notes <import <file> | list [--json] | delete <id> | restore <id> | stats> --data <dir>'

function parseArgs(argv) {
  const args = []
  let dataDir = process.env.NOTES_DATA
  let json = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data') dataDir = argv[++i]
    else if (argv[i] === '--json') json = true
    else args.push(argv[i])
  }
  return { args, dataDir, json }
}

// Reads a dump file (a JSON array of notes) and creates one note per record. Every record
// is validated before anything is written, so a bad file imports nothing.
async function importFile(store, file, out) {
  const records = JSON.parse(await readFile(file, 'utf8'))
  if (!Array.isArray(records)) throw new Error(`${file} must contain a JSON array`)
  const all = records.map((record, i) => {
    try {
      return validateNoteInput({ title: record?.title, body: record?.body, tags: record?.tags })
    } catch (err) {
      if (err instanceof HttpError) throw new Error(`record ${i + 1}: ${err.message}`)
      throw err
    }
  })
  for (const fields of all) await store.create(fields)
  out.write(`imported ${all.length} notes\n`)
}

async function listNotes(store, out, json) {
  const notes = sortNotes(await store.listLive(), 'title')
  if (json) out.write(JSON.stringify(notes.map(toJson)) + '\n')
  else for (const note of notes) out.write(toLine(note) + '\n')
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  const { args, dataDir, json } = parseArgs(argv)
  const [command, ...rest] = args
  const needsId = command === 'import' || command === 'delete' || command === 'restore'
  if (!dataDir || !['import', 'list', 'delete', 'restore', 'stats'].includes(command) || (needsId && rest.length !== 1)) {
    stderr.write(USAGE + '\n')
    return 2
  }
  const store = new NoteStore(dataDir)
  try {
    if (command === 'import') await importFile(store, rest[0], stdout)
    else if (command === 'list') await listNotes(store, stdout, json)
    else if (command === 'stats') {
      const all = await store.list()
      const live = all.filter(n => !n.deletedAt)
      const tags = new Set(live.flatMap(n => n.tags))
      stdout.write(JSON.stringify({ notes: live.length, deleted: all.length - live.length, tags: tags.size }) + '\n')
    } else {
      const note = await store.get(rest[0])
      if (!note) throw new Error(`no note with id ${rest[0]}`)
      if (command === 'delete') await store.softDelete(note.id)
      else await store.restore(note.id)
      stdout.write(`${command === 'delete' ? 'deleted' : 'restored'} ${note.id}\n`)
    }
    return 0
  } catch (err) {
    stderr.write(`notes: ${err.message}\n`)
    return 1
  }
}
