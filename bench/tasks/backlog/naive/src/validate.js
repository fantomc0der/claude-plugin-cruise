import { HttpError } from './http.js'

// The fields a client may set. Anything else in a request body is ignored.
export const EDITABLE_FIELDS = ['title', 'body', 'tags']

const MAX_TITLE_LENGTH = 200
const MAX_TAGS = 10

function fail(message) {
  throw new HttpError(400, 'validation_failed', message)
}

// Returns only the editable fields of `input`. With `partial`, every field is optional
// (PATCH); otherwise `title` is required (POST, import).
export function validateNoteInput(input, { partial = false } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) fail('a note must be a JSON object')
  if (!partial || input.title !== undefined) {
    if (typeof input.title !== 'string' || input.title.trim() === '') fail('title must be a non-empty string')
    if (input.title.length > MAX_TITLE_LENGTH) fail(`title must be at most ${MAX_TITLE_LENGTH} characters`)
  }
  if (input.body !== undefined && typeof input.body !== 'string') fail('body must be a string')
  if (input.tags !== undefined) {
    const ok = Array.isArray(input.tags) && input.tags.every(t => typeof t === 'string' && t.trim() !== '')
    if (!ok) fail('tags must be an array of non-empty strings')
    if (input.tags.length > MAX_TAGS) fail(`at most ${MAX_TAGS} tags`)
  }
  const fields = {}
  for (const key of EDITABLE_FIELDS) if (input[key] !== undefined) fields[key] = input[key]
  if (fields.tags) fields.tags = [...new Set(fields.tags.map(t => t.trim().toLowerCase()))]
  return fields
}
