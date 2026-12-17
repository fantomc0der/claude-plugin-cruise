import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// The data file holds { habits: [{ name, checkins: ["YYYY-MM-DD", ...] }] }. A missing file is
// an empty store; it is only created when something is written.
export function load(file) {
  if (!existsSync(file)) return { habits: [] }
  const data = JSON.parse(readFileSync(file, 'utf8'))
  if (!data || !Array.isArray(data.habits)) throw new Error(`${file} is not a habits data file`)
  return data
}

export function save(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n')
  renameSync(tmp, file)
}

export function keyOf(name) {
  return String(name).trim().toLowerCase()
}

export function findHabit(data, name) {
  const key = keyOf(name)
  return data.habits.find(h => keyOf(h.name) === key)
}
