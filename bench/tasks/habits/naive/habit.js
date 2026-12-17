#!/usr/bin/env node
import fs from 'node:fs'

const args = process.argv.slice(2)
const opts = { json: false }
const pos = []
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--json') opts.json = true
  else if (a === '--data') opts.data = args[++i]
  else if (a === '--today') opts.today = args[++i]
  else if (a === '--date') opts.date = args[++i]
  else pos.push(a)
}

function fail(msg) {
  console.error(msg)
  process.exit(1)
}

function validDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s))
}

const file = opts.data || 'habits.json'
const today = opts.today || new Date().toISOString().slice(0, 10)
if (!validDate(today)) fail(`invalid date: ${today}`)

function load() {
  if (!fs.existsSync(file)) return {}
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function save(db) {
  fs.writeFileSync(file, JSON.stringify(db, null, 2))
}

const DAY = 24 * 60 * 60 * 1000
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / DAY)

function stats(h, today) {
  const dates = [...h.dates].sort()
  if (dates.length === 0) return { habit: h.name, current: 0, longest: 0, last: null }
  let run = 1
  let longest = 1
  for (let i = 1; i < dates.length; i++) {
    // same day or the next day keeps the streak going
    if (daysBetween(dates[i - 1], dates[i]) <= 1) run++
    else run = 1
    longest = Math.max(longest, run)
  }
  const last = dates[dates.length - 1]
  const current = daysBetween(last, today) <= 1 ? run : 0
  return { habit: h.name, current, longest, last }
}

function show(s) {
  return `${s.habit}: ${s.current} day streak (longest ${s.longest})`
}

const [cmd, rawName] = pos
const name = rawName?.trim()
const key = name?.toLowerCase()
const db = load()

if (cmd === 'add') {
  if (!name) fail('usage: habit add <name>')
  if (db[key]) fail(`habit already exists: ${name}`)
  db[key] = { name, dates: [] }
  save(db)
  console.log(`added ${name}`)
} else if (cmd === 'done') {
  if (!db[key]) fail(`unknown habit: ${rawName}`)
  const date = opts.date || today
  if (!validDate(date)) fail(`invalid date: ${date}`)
  if (date > today) fail('cannot check in for a future date')
  db[key].dates.push(date)
  save(db)
  console.log(`checked in ${db[key].name} for ${date}`)
} else if (cmd === 'streak') {
  if (!db[key]) fail(`unknown habit: ${rawName}`)
  const s = stats(db[key], today)
  console.log(opts.json ? JSON.stringify(s) : show(s))
} else if (cmd === 'list') {
  const all = Object.keys(db).sort().map(k => stats(db[k], today))
  console.log(opts.json ? JSON.stringify(all) : all.map(show).join('\n'))
} else {
  fail('usage: habit <add|done|streak|list> [name]')
}
