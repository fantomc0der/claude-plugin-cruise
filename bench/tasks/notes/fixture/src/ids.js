import { randomBytes } from 'node:crypto'
import { HttpError } from './http.js'

const ID_PATTERN = /^[a-f0-9]{12}$/

export function newId() {
  return randomBytes(6).toString('hex')
}

export function isValidId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id)
}

export function assertValidId(id) {
  if (!isValidId(id)) throw new HttpError(400, 'invalid_id', 'note ids are 12 lowercase hex characters')
}
