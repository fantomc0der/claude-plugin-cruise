// The public shape of a note, in output order. Stored notes may carry other keys; they
// never leave the service.
export const NOTE_FIELDS = ['id', 'title', 'body', 'tags', 'createdAt', 'updatedAt', 'version', 'deletedAt']

export function toJson(note) {
  const out = {}
  for (const field of NOTE_FIELDS) if (note[field] !== undefined) out[field] = note[field]
  return out
}

// One line per note for the CLI: "<id>  <title>  [tag, tag]".
export function toLine(note) {
  const tags = note.tags?.length ? `  [${note.tags.join(', ')}]` : ''
  return `${note.id}  ${note.title}${tags}`
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsv(notes) {
  let out = 'id,title,body,tags,createdAt,updatedAt\r\n'
  for (const n of notes) out += [n.id, n.title, n.body, n.tags.join(';'), n.createdAt, n.updatedAt].map(csvCell).join(',') + '\r\n'
  return out
}
