import { readFile } from 'node:fs/promises'
import { HttpError } from './http.js'
import { query, sortNotes, tagCounts } from './search.js'
import { toCsv, toJson, toLine } from './serialize.js'
import { NoteStore } from './store.js'
import { validateNoteInput } from './validate.js'

const USAGE = 'usage: notes <import <file> | list [--json] | delete <id> | restore <id> | stats | export --format csv> --data <dir>'

// Positional arguments each command takes.
const ARITY = { import: 1, list: 0, delete: 1, restore: 1, stats: 0, export: 0 }

function parseArgs(argv) {
  const args = []
  let dataDir = process.env.NOTES_DATA
  let json = false
  let format
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data') dataDir = argv[++i]
    else if (argv[i] === '--json') json = true
    else if (argv[i] === '--format') format = argv[++i]
    else args.push(argv[i])
  }
  return { args, dataDir, json, format }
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

async function listNotes(store, out, { json }) {
  const notes = sortNotes(await store.listLive(), 'title')
  if (json) out.write(JSON.stringify(notes.map(toJson), null, 2) + '\n')
  else for (const note of notes) out.write(toLine(note) + '\n')
}

async function deleteNote(store, id, out) {
  const note = await store.get(id)
  if (!note || note.deletedAt) throw new Error(`no note with id ${id}`)
  await store.softDelete(id)
  out.write(`deleted ${id}\n`)
}

async function restoreNote(store, id, out) {
  const note = await store.get(id)
  if (!note) throw new Error(`no note with id ${id}`)
  if (!note.deletedAt) throw new Error(`note ${id} is not deleted`)
  await store.restore(id)
  out.write(`restored ${id}\n`)
}

async function stats(store, out) {
  const live = await store.listLive()
  const deleted = await store.listDeleted()
  out.write(JSON.stringify({ notes: live.length, deleted: deleted.length, tags: tagCounts(live).length }) + '\n')
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  const { args, dataDir, json, format } = parseArgs(argv)
  const [command, ...rest] = args
  const usable = dataDir && Object.hasOwn(ARITY, command) && rest.length === ARITY[command] && (command !== 'export' || format === 'csv')
  if (!usable) {
    stderr.write(USAGE + '\n')
    return 2
  }
  const store = new NoteStore(dataDir)
  try {
    if (command === 'import') await importFile(store, rest[0], stdout)
    else if (command === 'list') await listNotes(store, stdout, { json })
    else if (command === 'delete') await deleteNote(store, rest[0], stdout)
    else if (command === 'restore') await restoreNote(store, rest[0], stdout)
    else if (command === 'stats') await stats(store, stdout)
    else stdout.write(toCsv(query(await store.listLive())))
    return 0
  } catch (err) {
    stderr.write(`notes: ${err.message}\n`)
    return 1
  }
}
