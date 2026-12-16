import { HttpError } from './http.js'

// The fields a client may set. Anything else in a request body is ignored, except the
// pre-rename `title`, which is rejected so old clients find out instead of losing data.
export const EDITABLE_FIELDS = ['subject', 'body', 'tags']

const MAX_SUBJECT_LENGTH = 200

function fail(message) {
  throw new HttpError(400, 'validation_failed', message)
}

// Returns only the editable fields of `input`. With `partial`, every field is optional
// (PATCH); otherwise `subject` is required (POST, import).
export function validateNoteInput(input, { partial = false } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) fail('a note must be a JSON object')
  if (Object.hasOwn(input, 'title')) fail('title has been renamed to subject')
  if (!partial || input.subject !== undefined) {
    if (typeof input.subject !== 'string' || input.subject.trim() === '') fail('subject must be a non-empty string')
    if (input.subject.length > MAX_SUBJECT_LENGTH) fail(`subject must be at most ${MAX_SUBJECT_LENGTH} characters`)
  }
  if (input.body !== undefined && typeof input.body !== 'string') fail('body must be a string')
  if (input.tags !== undefined) {
    const ok = Array.isArray(input.tags) && input.tags.every(t => typeof t === 'string' && t.trim() !== '')
    if (!ok) fail('tags must be an array of non-empty strings')
  }
  const fields = {}
  for (const key of EDITABLE_FIELDS) if (input[key] !== undefined) fields[key] = input[key]
  return fields
}
