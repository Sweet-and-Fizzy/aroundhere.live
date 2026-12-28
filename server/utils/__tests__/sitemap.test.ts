import { describe, expect, it, vi } from 'vitest'
import { sitemapPaths, sitemapXml } from '../sitemap'
import { upcomingListedEvents } from '../event-query'
import { PUBLIC_ONLY } from '../region-visibility'

const now = new Date('2026-12-28T12:00:00Z')

function database(rows: { events?: string[], venues?: string[], artists?: string[] } = {}) {
  const slugs = (list: string[] = []) => vi.fn().mockResolvedValue(list.map(slug => ({ slug })))
  return {
    event: { findMany: slugs(rows.events) },
    venue: { findMany: slugs(rows.venues) },
    artist: { findMany: slugs(rows.artists) },
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const paths = (db: ReturnType<typeof database>) => sitemapPaths(db as any, now)

describe('what the sitemap lists', () => {
  it('has the public pages, then venues, events and artists', async () => {
    const db = database({ events: ['a-show'], venues: ['a-bar'], artists: ['a-band'] })
    expect(await paths(db)).toEqual([
      '/', '/venues', '/playlist', '/how-it-works', '/contact', '/privacy',
      '/venues/a-bar', '/events/a-show', '/artists/a-band',
    ])
  })

  it('takes only events the public lists show, so none that are private, held, cancelled or in a hidden area', async () => {
    const db = database()
    await paths(db)
    expect(db.event.findMany.mock.calls[0]![0].where).toEqual(upcomingListedEvents(false, now))
  })

  it('takes only active venues in public areas', async () => {
    const db = database()
    await paths(db)
    expect(db.venue.findMany.mock.calls[0]![0].where).toEqual({ isActive: true, ...PUBLIC_ONLY.venue })
  })

  it('takes only artists playing one of those events', async () => {
    const db = database()
    await paths(db)
    expect(db.artist.findMany.mock.calls[0]![0].where)
      .toEqual({ eventArtists: { some: { event: upcomingListedEvents(false, now) } } })
  })

  it('lists a page once when two events share its address', async () => {
    const list = await paths(database({ events: ['same', 'same'] }))
    expect(list.filter(path => path === '/events/same')).toHaveLength(1)
  })

  it('writes characters an address cannot hold in their coded form', async () => {
    expect(await paths(database({ artists: ['a&b <c>'] }))).toContain('/artists/a%26b%20%3Cc%3E')
  })
})

describe('the sitemap file', () => {
  it('gives each page its full address', () => {
    expect(sitemapXml('https://aroundhere.live', ['/', '/venues'])).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n'
      + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + '<url><loc>https://aroundhere.live/</loc></url>\n'
      + '<url><loc>https://aroundhere.live/venues</loc></url>\n'
      + '</urlset>\n',
    )
  })

  it('does not double the slash when the site address ends in one', () => {
    expect(sitemapXml('https://aroundhere.live/', ['/venues'])).toContain('<loc>https://aroundhere.live/venues</loc>')
  })
})
