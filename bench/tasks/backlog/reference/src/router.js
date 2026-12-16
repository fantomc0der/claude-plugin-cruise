// A tiny method + path router. Patterns use `:name` for one path segment; params are the
// raw (still percent-encoded) segments. Every GET route also answers HEAD; Node drops the
// body of a HEAD response, so the GET handler serves both.
export function createRouter() {
  const routes = []

  function add(method, pattern, handler) {
    routes.push({ method, parts: pattern.split('/').filter(Boolean), handler })
  }

  function matchParts(parts, segments) {
    if (parts.length !== segments.length) return null
    const params = {}
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith(':')) params[parts[i].slice(1)] = segments[i]
      else if (parts[i] !== segments[i]) return null
    }
    return params
  }

  // Returns { handler, params }, { allowed } when the path exists under other methods, or null.
  function match(method, pathname) {
    const segments = pathname.split('/').filter(Boolean)
    const allowed = []
    for (const route of routes) {
      const params = matchParts(route.parts, segments)
      if (!params) continue
      if (route.method === method || (method === 'HEAD' && route.method === 'GET')) return { handler: route.handler, params }
      allowed.push(route.method)
      if (route.method === 'GET') allowed.push('HEAD')
    }
    return allowed.length ? { allowed } : null
  }

  return { add, match }
}
