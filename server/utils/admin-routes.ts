/** Every request under these paths needs an admin or moderator. */
const ADMIN_AREAS = [
  '/api/admin',
  '/api/agent',
  '/api/scrapers',
  '/api/jobs',
  '/api/musicbrainz',
  '/api/spotify',
]

/** The one request under an admin area that the public playlist page needs. */
const PUBLIC_EXCEPTIONS: Array<{ method: string; path: string }> = [
  { method: 'GET', path: '/api/spotify/playlists' },
]

/** Single admin routes that sit beside public ones. */
const ADMIN_ROUTES: Array<{ pattern: RegExp; methods?: string[] }> = [
  // A venue's scraper details
  { pattern: /^\/api\/venues\/[^/]*\/scraper$/ },
  // Editing an artist; reading artists stays public
  { pattern: /^\/api\/artists\/[^/]*$/, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  // Editing the artists on an event; reading them stays public
  { pattern: /^\/api\/events\/[^/]*\/artists(\/[^/]*)?$/, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
]

function under(path: string, area: string): boolean {
  return path === area || path.startsWith(area + '/')
}

/**
 * Whether a request must come from a signed-in admin or moderator. `path` may
 * carry a query string. Handlers may add stricter checks of their own.
 */
export function requiresAdmin(method: string, path: string): boolean {
  const verb = method.toUpperCase()
  const clean = (path.split('?')[0] ?? '').replace(/\/$/, '') || '/'

  if (PUBLIC_EXCEPTIONS.some(e => e.method === verb && e.path === clean)) return false
  if (ADMIN_AREAS.some(area => under(clean, area))) return true
  return ADMIN_ROUTES.some(r => r.pattern.test(clean) && (!r.methods || r.methods.includes(verb)))
}
