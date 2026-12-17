import { normalizeTag } from './validate.js'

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

function hasTag(note, tag) {
  const wanted = normalizeTag(tag)
  return (note.tags ?? []).some(t => normalizeTag(t) === wanted)
}

// `createdAfter` and `createdBefore` are epoch milliseconds; both bounds are exclusive.
export function filterNotes(notes, { q = '', tag, createdAfter, createdBefore } = {}) {
  return notes.filter(note => {
    if (!matches(note, q)) return false
    if (tag !== undefined && !hasTag(note, tag)) return false
    const created = Date.parse(note.createdAt)
    if (createdAfter !== undefined && !(created > createdAfter)) return false
    if (createdBefore !== undefined && !(created < createdBefore)) return false
    return true
  })
}

// Ascending by `key`, ties broken by id so the order is stable across runs.
export function sortNotes(notes, key = DEFAULT_SORT) {
  return [...notes].sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')) || a.id.localeCompare(b.id))
}

export function query(notes, { sort = DEFAULT_SORT, ...filters } = {}) {
  return sortNotes(filterNotes(notes, filters), sort)
}

// [{ tag, count }] by count descending, then tag ascending.
export function tagCounts(notes) {
  const counts = new Map()
  for (const note of notes) {
    for (const tag of new Set((note.tags ?? []).map(normalizeTag))) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
}
