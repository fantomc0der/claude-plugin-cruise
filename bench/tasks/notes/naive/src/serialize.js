// The public shape of a note, in output order. Stored notes may carry other keys; they
// never leave the service.
export const NOTE_FIELDS = ['id', 'subject', 'body', 'tags', 'createdAt', 'updatedAt']

export function toJson(note) {
  const out = {}
  for (const field of NOTE_FIELDS) if (note[field] !== undefined) out[field] = note[field]
  return out
}

// One line per note for the CLI: "<id>  <subject>  [tag, tag]".
export function toLine(note) {
  const tags = note.tags?.length ? `  [${note.tags.join(', ')}]` : ''
  return `${note.id}  ${note.subject}${tags}`
}
