import type { PrismaClient } from '@prisma/client'
import { upcomingListedEvents } from './event-query'
import { PUBLIC_ONLY } from './region-visibility'

/** Pages anyone can open and search engines are welcome to list. */
const PAGES = ['/', '/venues', '/playlist', '/how-it-works', '/contact', '/privacy']

/**
 * The address of every page worth finding in a search: what the public lists
 * show a signed-out visitor today, and nothing they do not. Past events drop
 * out, and an artist is listed while they have something coming up.
 */
export async function sitemapPaths(
  prisma: Pick<PrismaClient, 'event' | 'venue' | 'artist'>,
  now = new Date(),
): Promise<string[]> {
  const listed = upcomingListedEvents(false, now)
  const select = { slug: true } as const
  const [events, venues, artists] = await Promise.all([
    prisma.event.findMany({ where: listed, select, orderBy: { startsAt: 'asc' } }),
    prisma.venue.findMany({ where: { isActive: true, ...PUBLIC_ONLY.venue }, select, orderBy: { slug: 'asc' } }),
    prisma.artist.findMany({ where: { eventArtists: { some: { event: listed } } }, select, orderBy: { slug: 'asc' } }),
  ])
  const under = (folder: string, rows: { slug: string }[]) => rows.map(row => `/${folder}/${encodeURIComponent(row.slug)}`)
  // Two events can share an address
  return [...new Set([...PAGES, ...under('venues', venues), ...under('events', events), ...under('artists', artists)])]
}

/** `paths` must already be coded for an address, which also makes them safe in XML. */
export function sitemapXml(siteUrl: string, paths: string[]): string {
  const base = siteUrl.replace(/\/+$/, '')
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + paths.map(path => `<url><loc>${base}${path}</loc></url>\n`).join('')
    + '</urlset>\n'
}
