import { readFile } from 'node:fs/promises'
import { HttpError } from './http.js'
import { sortNotes } from './search.js'
import { toLine } from './serialize.js'
import { NoteStore } from './store.js'
import { validateNoteInput } from './validate.js'

const USAGE = 'usage: notes <import <file> | list> --data <dir>'

function parseArgs(argv) {
  const args = []
  let dataDir = process.env.NOTES_DATA
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data') dataDir = argv[++i]
    else args.push(argv[i])
  }
  return { args, dataDir }
}

// Reads a dump file (a JSON array of notes) and creates one note per record. Every record
// is validated before anything is written, so a bad file imports nothing. Older dumps
// name the subject `title`; either name is accepted.
async function importFile(store, file, out) {
  const records = JSON.parse(await readFile(file, 'utf8'))
  if (!Array.isArray(records)) throw new Error(`${file} must contain a JSON array`)
  const all = records.map((record, i) => {
    try {
      return validateNoteInput({ subject: record?.subject ?? record?.title, body: record?.body, tags: record?.tags })
    } catch (err) {
      if (err instanceof HttpError) throw new Error(`record ${i + 1}: ${err.message}`)
      throw err
    }
  })
  for (const fields of all) await store.create(fields)
  out.write(`imported ${all.length} notes\n`)
}

async function listNotes(store, out) {
  for (const note of sortNotes(await store.list(), 'subject')) out.write(toLine(note) + '\n')
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  const { args, dataDir } = parseArgs(argv)
  const [command, ...rest] = args
  if (!dataDir || !['import', 'list'].includes(command) || (command === 'import' && rest.length !== 1)) {
    stderr.write(USAGE + '\n')
    return 2
  }
  const store = new NoteStore(dataDir)
  try {
    if (command === 'import') await importFile(store, rest[0], stdout)
    else await listNotes(store, stdout)
    return 0
  } catch (err) {
    stderr.write(`notes: ${err.message}\n`)
    return 1
  }
}
