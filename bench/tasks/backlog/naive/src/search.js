// Text fields `q` is matched against as a case-insensitive substring. Tags match exactly.
export const SEARCH_FIELDS = ['title', 'body']

export const SORT_KEYS = ['title', 'createdAt', 'updatedAt']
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

export function query(notes, { q = '', sort = DEFAULT_SORT, tag, createdAfter, createdBefore } = {}) {
  const filtered = notes.filter(note => {
    if (!matches(note, q)) return false
    if (tag && !note.tags.includes(tag)) return false
    if (createdAfter && new Date(note.createdAt) <= createdAfter) return false
    if (createdBefore && new Date(note.createdAt) >= createdBefore) return false
    return true
  })
  return sortNotes(filtered, sort)
}

export function tagCounts(notes) {
  const counts = {}
  for (const note of notes) for (const tag of note.tags) counts[tag] = (counts[tag] ?? 0) + 1
  return Object.entries(counts)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}
