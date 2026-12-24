// The venues page lists only the home area, and only once a script has worked
// that out. Readers without scripts (crawlers, tools) get this instead: a plain
// link to every public venue page, written into a <noscript> block.

export interface VenueLinkGroup {
  area: string | null
  venues: Array<{ name: string, slug: string }>
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function venueLinksHtml(groups: VenueLinkGroup[]): string {
  if (groups.length === 0) return ''
  const sections = groups.map((group) => {
    const links = group.venues
      .map(v => `<li><a href="/venues/${encodeURIComponent(v.slug)}">${escapeHtml(v.name)}</a></li>`)
      .join('')
    return `<h3>${escapeHtml(group.area ?? 'More venues')}</h3><ul>${links}</ul>`
  })
  return `<h2>Venues by area</h2>${sections.join('')}`
}
