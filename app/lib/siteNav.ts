// What the shared header links to, for whom. Pure; the header and its phone menu
// both render from here so the two cannot drift apart.

export interface NavLink {
  label: string
  to: string
  icon?: string
}

export interface NavUser {
  email?: string | null
  role?: string | null
}

export const MAIN_LINKS: NavLink[] = [
  { label: 'Events', to: '/' },
  { label: 'Venues', to: '/venues' },
  { label: 'Playlist', to: '/playlist' },
  // The how-it-works page under a shorter name; its address stays
  { label: 'About', to: '/how-it-works' },
  { label: 'Contact', to: '/contact' },
]

function clean(path: string): string {
  return path.replace(/\/+$/, '') || '/'
}

/**
 * 'page' when the link's own page is open, 'section' for a page beneath it,
 * null otherwise. Events lives at the root, so its section is the event pages.
 */
export function linkState(to: string, path: string): 'page' | 'section' | null {
  const here = clean(path)
  const link = clean(to)
  if (here === link) return 'page'
  const section = link === '/' ? '/events' : link
  return here === section || here.startsWith(section + '/') ? 'section' : null
}

export function accountLinks(user: NavUser | null | undefined): NavLink[] {
  if (!user) return []
  return [
    { label: 'Events you added', icon: 'i-heroicons-calendar-days', to: '/my-events' },
    { label: 'Submit Event', icon: 'i-heroicons-plus-circle', to: '/events/submit' },
    { label: 'My Interests', icon: 'i-heroicons-heart', to: '/interests' },
    { label: 'Settings', icon: 'i-heroicons-cog-6-tooth', to: '/settings' },
  ]
}

export function adminLinks(user: NavUser | null | undefined): NavLink[] {
  if (user?.role !== 'ADMIN' && user?.role !== 'MODERATOR') return []
  const links: NavLink[] = [
    { label: 'Submissions', icon: 'i-heroicons-inbox-arrow-down', to: '/admin/submissions' },
    { label: 'Reports', icon: 'i-heroicons-flag', to: '/admin/reports' },
    { label: 'Venue Claims', icon: 'i-heroicons-shield-check', to: '/admin/venue-claims' },
    { label: 'Artists', icon: 'i-heroicons-user-group', to: '/admin/artists' },
    { label: 'Venues', icon: 'i-heroicons-building-storefront', to: '/admin/venues' },
    { label: 'Regions', icon: 'i-heroicons-map', to: '/admin/regions' },
    { label: 'Scrapers', icon: 'i-heroicons-code-bracket', to: '/admin/scrapers' },
    { label: 'Spotify', icon: 'i-heroicons-musical-note', to: '/admin/spotify' },
    { label: 'Cancelled Events', icon: 'i-heroicons-x-circle', to: '/admin/events/cancelled' },
    { label: 'Held Events', icon: 'i-heroicons-eye-slash', to: '/admin/events/held' },
  ]
  if (user.role === 'ADMIN') links.push({ label: 'Users', icon: 'i-heroicons-users', to: '/admin/users' })
  return links
}

export interface MenuSection {
  id: 'pages' | 'account' | 'admin'
  heading?: string
  /** A line under the heading, such as the signed-in address. */
  note?: string
  links: NavLink[]
  /** The section ends with a Sign out button. */
  signOut: boolean
}

/** The phone menu, top to bottom. */
export function phoneMenu(user: NavUser | null | undefined): MenuSection[] {
  const sections: MenuSection[] = [{ id: 'pages', links: MAIN_LINKS, signOut: false }]
  if (!user) {
    sections.push({ id: 'account', links: [{ label: 'Sign in', icon: 'i-heroicons-user-circle', to: '/login' }], signOut: false })
    return sections
  }
  sections.push({ id: 'account', heading: 'Your account', note: user.email ?? undefined, links: accountLinks(user), signOut: true })
  const admin = adminLinks(user)
  if (admin.length > 0) sections.push({ id: 'admin', heading: 'Admin', links: admin, signOut: false })
  return sections
}
