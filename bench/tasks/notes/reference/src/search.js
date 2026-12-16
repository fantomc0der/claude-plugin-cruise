// Text fields `q` is matched against as a case-insensitive substring. Tags match exactly.
export const SEARCH_FIELDS = ['subject', 'body']

export const SORT_KEYS = ['subject', 'createdAt', 'updatedAt']
export const DEFAULT_SORT = 'createdAt'

export function matches(note, q) {
  const needle = q.trim().toLowerCase()
  if (needle === '') return true
  if (SEARCH_FIELDS.some(field => String(note[field] ?? '').toLowerCase().includes(needle))) return true
  return (note.tags ?? []).some(tag => tag.toLowerCase() === needle)
}

// Ascending by `key`, ties broken by id so the order is stable across runs.
export function sortNotes(notes, key = DEFAULT_SORT) {
  return [...notes].sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')) || a.id.localeCompare(b.id))
}

export function query(notes, { q = '', sort = DEFAULT_SORT } = {}) {
  return sortNotes(notes.filter(note => matches(note, q)), sort)
}
