// A tiny method + path router. Patterns use `:name` for one path segment; params are the
// raw (still percent-encoded) segments. HEAD is served by the GET handler.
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
    const wanted = method === 'HEAD' ? 'GET' : method
    for (const route of routes) {
      const params = matchParts(route.parts, segments)
      if (!params) continue
      if (route.method === wanted) return { handler: route.handler, params }
      allowed.push(route.method)
    }
    return allowed.length ? { allowed } : null
  }

  return { add, match }
}
