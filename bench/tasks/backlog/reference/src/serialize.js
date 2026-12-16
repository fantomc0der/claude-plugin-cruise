// The public shape of a note, in output order. Stored notes may carry other keys (such as
// `history`); they never leave the service. `deletedAt` appears only on soft-deleted notes.
export const NOTE_FIELDS = ['id', 'title', 'body', 'tags', 'createdAt', 'updatedAt', 'version', 'deletedAt']

export function toJson(note) {
  const out = {}
  for (const field of NOTE_FIELDS) if (note[field] !== undefined) out[field] = note[field]
  if (out.version === undefined) out.version = 1
  return out
}

// One line per note for the CLI: "<id>  <title>  [tag, tag]".
export function toLine(note) {
  const tags = note.tags?.length ? `  [${note.tags.join(', ')}]` : ''
  return `${note.id}  ${note.title}${tags}`
}

export const CSV_COLUMNS = ['id', 'title', 'body', 'tags', 'createdAt', 'updatedAt']

// A cell a spreadsheet would run as a formula gets a leading quote; then RFC 4180 quoting.
export function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`
  return text
}

export function toCsv(notes) {
  const rows = [CSV_COLUMNS.join(',')]
  for (const note of notes) {
    rows.push(CSV_COLUMNS.map(col => csvCell(col === 'tags' ? (note.tags ?? []).join(';') : note[col])).join(','))
  }
  return rows.map(row => `${row}\r\n`).join('')
}
