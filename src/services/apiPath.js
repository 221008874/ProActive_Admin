// The store API's URL, normalised in one place.
//
// VITE_STORE_API_BASE has been written two ways in practice: with the /api
// suffix (https://store.example/api) and without it (https://store.example).
// Call sites are split too - the catalogue rebuild asks for /api/admin/... while
// the bills panel asks for /admin/... - so with any single env value exactly one
// of them used to 404. Both are made to work here: the base is reduced to its
// origin and /api is prepended exactly once.

/** The configured base, without a trailing slash or a trailing /api. */
export function normalizeApiBase(raw) {
  return String(raw ?? '').trim().replace(/\/+$/, '').replace(/\/api$/, '')
}

/** Absolute URL for a store API path, under either convention. */
export function apiUrl(base, path) {
  const origin = normalizeApiBase(base)
  if (!origin) return ''
  const clean = String(path ?? '')
  const withApi =
    clean === '/api' || clean.startsWith('/api/')
      ? clean
      : `/api${clean.startsWith('/') ? '' : '/'}${clean}`
  return `${origin}${withApi}`
}
