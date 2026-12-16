export class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function sendJson(res, status, value) {
  sendText(res, status, 'application/json; charset=utf-8', JSON.stringify(value))
}

export function sendText(res, status, contentType, text) {
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

export function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } })
}

const MAX_BODY_BYTES = 64 * 1024

export async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'payload_too_large', `request body exceeds ${MAX_BODY_BYTES} bytes`)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') throw new HttpError(400, 'invalid_json', 'request body must be a JSON document')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'invalid_json', 'request body is not valid JSON')
  }
}
