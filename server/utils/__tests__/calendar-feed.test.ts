import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes } from 'node:crypto'
import { eventFilterConditions, feedListingConditions, isPublicListing, publicListingConditions } from '../event-query'
import {
  FEED_EVENT_LIMIT,
  calendarEtag,
  calendarHeaders,
  etagMatches,
  feedKeyFor,
  isFeedKey,
  newFeedKey,
  personalFeed,
  replaceFeedKey,
  venueFeed,
  venueHasFeed,
} from '../calendar-feed'

const NOW = new Date('2026-12-24T15:00:00Z')
const OPTIONS = { siteUrl: 'https://aroundhere.live', now: NOW }
const KEY = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345'

const venueFindFirst = vi.fn()
const eventFindMany = vi.fn()
const userFindFirst = vi.fn()
const userFindUnique = vi.fn()
const userUpdateMany = vi.fn()

const prisma = {
  venue: { findFirst: venueFindFirst },
  event: { findMany: eventFindMany },
  user: { findFirst: userFindFirst, findUnique: userFindUnique, updateMany: userUpdateMany },
} as unknown as PrismaClient

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'evt1',
    slug: 'the-band-2027-01-09',
    title: 'The Band',
    startsAt: new Date('2027-01-10T01:00:00Z'),
    endsAt: null,
    startTimeUnknown: false,
    isCancelled: false,
    updatedAt: new Date('2026-12-20T12:00:00Z'),
    summary: null,
    description: null,
    locationName: null,
    locationAddress: null,
    locationCity: null,
    locationState: null,
    region: { timezone: 'America/New_York' },
    venue: { name: 'The Iron Horse', address: '20 Center St', city: 'Northampton', state: 'MA', postalCode: '01060' },
    ...overrides,
  }
}

function eventWhere(): { AND: unknown[] } {
  return eventFindMany.mock.lastCall![0].where
}

beforeEach(() => {
  vi.clearAllMocks()
  eventFindMany.mockResolvedValue([])
})

describe('publicListingConditions', () => {
  it('is approved, not private, and in an area open to everyone', () => {
    expect(publicListingConditions()).toEqual([
      { reviewStatus: 'APPROVED' },
      { OR: [{ eventType: { not: 'PRIVATE' } }, { eventType: null }] },
      { region: { isPublic: true } },
    ])
  })
})

describe('feedListingConditions', () => {
  it('is what the site\'s lists require: approved, classified, not private, in an open area', () => {
    const list = eventFilterConditions({ startDate: NOW, musicOnly: false, nonMusicOnly: false })
    expect(feedListingConditions()).toEqual([
      { reviewStatus: 'APPROVED' },
      { isMusic: { not: null }, OR: [{ eventType: { not: 'PRIVATE' } }, { eventType: null }] },
      { region: { isPublic: true } },
    ])
    for (const condition of feedListingConditions()) expect(list).toContainEqual(condition)
  })
})

describe('isPublicListing', () => {
  const open = { reviewStatus: 'APPROVED', eventType: 'MUSIC', region: { isPublic: true } }

  it('is true for an approved, not private event in an open area, classified or not', () => {
    expect(isPublicListing(open)).toBe(true)
    expect(isPublicListing({ ...open, eventType: null })).toBe(true)
  })

  it('is false for anything else', () => {
    expect(isPublicListing({ ...open, reviewStatus: 'PENDING' })).toBe(false)
    expect(isPublicListing({ ...open, reviewStatus: 'REJECTED' })).toBe(false)
    expect(isPublicListing({ ...open, eventType: 'PRIVATE' })).toBe(false)
    expect(isPublicListing({ ...open, region: { isPublic: false } })).toBe(false)
  })
})

describe('venueHasFeed', () => {
  it('is true only for an active venue in an open area', () => {
    expect(venueHasFeed({ isActive: true, region: { isPublic: true } })).toBe(true)
    expect(venueHasFeed({ isActive: false, region: { isPublic: true } })).toBe(false)
    expect(venueHasFeed({ isActive: true, region: { isPublic: false } })).toBe(false)
  })
})

describe('feed keys', () => {
  it('are made from 24 random bytes', () => {
    const random = vi.fn((size: number) => randomBytes(size))
    const key = newFeedKey(random)
    expect(random).toHaveBeenCalledOnce()
    expect(random).toHaveBeenCalledWith(24)
    expect(key).toBe(random.mock.results[0]!.value.toString('base64url'))
    expect(Buffer.from(key, 'base64url')).toHaveLength(24)
  })

  it('are long, random and safe to put in an address', () => {
    const keys = new Set(Array.from({ length: 50 }, () => newFeedKey()))
    expect(keys.size).toBe(50)
    for (const key of keys) {
      // 32 base64url characters carry 192 bits
      expect(key).toMatch(/^[A-Za-z0-9_-]{32}$/)
      expect(isFeedKey(key)).toBe(true)
    }
  })

  it('recognises only well-formed keys', () => {
    expect(isFeedKey(KEY)).toBe(true)
    expect(isFeedKey(KEY.slice(1))).toBe(false)
    expect(isFeedKey(`${KEY}a`)).toBe(false)
    expect(isFeedKey(`${KEY.slice(0, 31)}/`)).toBe(false)
    expect(isFeedKey('')).toBe(false)
    expect(isFeedKey(undefined)).toBe(false)
    expect(isFeedKey(42)).toBe(false)
  })
})

describe('venueFeed', () => {
  it('finds only an active venue in an area open to everyone', async () => {
    venueFindFirst.mockResolvedValue(null)

    expect(await venueFeed(prisma, 'iron-horse', OPTIONS)).toBeNull()
    expect(venueFindFirst.mock.lastCall![0].where).toEqual({
      slug: 'iron-horse',
      isActive: true,
      region: { isPublic: true },
    })
    expect(eventFindMany).not.toHaveBeenCalled()
  })

  it('lists the venue\'s coming events by the public listing rules, soonest first, capped', async () => {
    venueFindFirst.mockResolvedValue({ id: 'v1', name: 'The Iron Horse', slug: 'iron-horse', region: { timezone: 'America/Chicago' } })
    eventFindMany.mockResolvedValue([row()])

    const feed = await venueFeed(prisma, 'iron-horse', OPTIONS)

    const query = eventFindMany.mock.lastCall![0]
    for (const condition of feedListingConditions()) expect(query.where.AND).toContainEqual(condition)
    expect(query.where.AND).toContainEqual({ venueId: 'v1' })
    expect(query.where.AND).toContainEqual({ startsAt: { gte: new Date('2026-12-24T12:00:00Z') } })
    expect(query.orderBy).toEqual([{ startsAt: 'asc' }, { id: 'asc' }])
    expect(query.take).toBe(FEED_EVENT_LIMIT)
    expect(FEED_EVENT_LIMIT).toBe(500)
    expect(eventFindMany).toHaveBeenCalledOnce()

    expect(feed!.filename).toBe('iron-horse.ics')
    expect(feed!.ics).toContain('X-WR-CALNAME:The Iron Horse\r\n')
    expect(feed!.ics).toContain('X-WR-TIMEZONE:America/Chicago\r\n')
    expect(feed!.ics).toContain('UID:evt1@aroundhere.live\r\n')
    expect(feed!.ics).toContain('URL:https://aroundhere.live/events/the-band-2027-01-09\r\n')
  })

  it('keeps cancelled events in the feed', async () => {
    venueFindFirst.mockResolvedValue({ id: 'v1', name: 'The Iron Horse', slug: 'iron-horse', region: { timezone: 'America/New_York' } })
    eventFindMany.mockResolvedValue([row({ isCancelled: true })])

    const feed = await venueFeed(prisma, 'iron-horse', OPTIONS)

    expect(JSON.stringify(eventWhere())).not.toContain('isCancelled')
    expect(feed!.ics).toContain('STATUS:CANCELLED\r\n')
  })

  it('does not look up a slug that is not a slug', async () => {
    expect(await venueFeed(prisma, '', OPTIONS)).toBeNull()
    expect(await venueFeed(prisma, undefined, OPTIONS)).toBeNull()
    expect(venueFindFirst).not.toHaveBeenCalled()
  })
})

describe('personalFeed', () => {
  it('finds nothing for a malformed key without looking it up', async () => {
    expect(await personalFeed(prisma, 'short', OPTIONS)).toBeNull()
    expect(await personalFeed(prisma, undefined, OPTIONS)).toBeNull()
    expect(userFindFirst).not.toHaveBeenCalled()
    expect(eventFindMany).not.toHaveBeenCalled()
  })

  it('finds nothing for a key no active account holds', async () => {
    userFindFirst.mockResolvedValue(null)

    expect(await personalFeed(prisma, KEY, OPTIONS)).toBeNull()
    expect(userFindFirst.mock.lastCall![0].where).toEqual({ calendarFeedKey: KEY, isActive: true })
    expect(eventFindMany).not.toHaveBeenCalled()
  })

  it('gathers favourite venues, followed artists and marked events in one query', async () => {
    userFindFirst.mockResolvedValue({ id: 'u1', region: { timezone: 'America/Chicago' } })
    eventFindMany.mockResolvedValue([row(), row({ id: 'evt2' })])

    const feed = await personalFeed(prisma, KEY, OPTIONS)

    const query = eventFindMany.mock.lastCall![0]
    expect(eventFindMany).toHaveBeenCalledOnce()
    expect(query.where.AND).toContainEqual({
      OR: [
        { venue: { favoritedBy: { some: { userId: 'u1' } } } },
        { eventArtists: { some: { artist: { favoritedBy: { some: { userId: 'u1' } } } } } },
        { userAttendance: { some: { userId: 'u1', status: { in: ['INTERESTED', 'GOING'] } } } },
      ],
    })
    expect(query.where.AND).toContainEqual({ startsAt: { gte: new Date('2026-12-24T12:00:00Z') } })
    expect(query.orderBy).toEqual([{ startsAt: 'asc' }, { id: 'asc' }])
    expect(query.take).toBe(FEED_EVENT_LIMIT)

    expect(feed!.filename).toBe('aroundhere-my-events.ics')
    expect(feed!.ics).toContain('X-WR-CALNAME:My AroundHere.live events\r\n')
    expect(feed!.ics).toContain('X-WR-TIMEZONE:America/Chicago\r\n')
    expect(feed!.ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  })

  it('applies the public listing rules whoever the account is', async () => {
    userFindFirst.mockResolvedValue({ id: 'admin1', role: 'ADMIN', region: null })

    const feed = await personalFeed(prisma, KEY, OPTIONS)

    for (const condition of feedListingConditions()) expect(eventWhere().AND).toContainEqual(condition)
    expect(feed!.ics).toContain('X-WR-TIMEZONE:America/New_York\r\n')
  })
})

describe('feedKeyFor', () => {
  it('returns the key an account already has', async () => {
    userFindUnique.mockResolvedValue({ calendarFeedKey: KEY, isActive: true })

    expect(await feedKeyFor(prisma, 'u1')).toBe(KEY)
    expect(userUpdateMany).not.toHaveBeenCalled()
  })

  it('makes one the first time, and never overwrites one made meanwhile', async () => {
    userFindUnique
      .mockResolvedValueOnce({ calendarFeedKey: null, isActive: true })
      .mockResolvedValueOnce({ calendarFeedKey: KEY, isActive: true })

    expect(await feedKeyFor(prisma, 'u1')).toBe(KEY)
    const update = userUpdateMany.mock.lastCall![0]
    expect(update.where).toEqual({ id: 'u1', calendarFeedKey: null })
    expect(isFeedKey(update.data.calendarFeedKey)).toBe(true)
  })

  it('gives nothing for a missing or inactive account', async () => {
    userFindUnique.mockResolvedValue(null)
    expect(await feedKeyFor(prisma, 'gone')).toBeNull()
    userFindUnique.mockResolvedValue({ calendarFeedKey: KEY, isActive: false })
    expect(await feedKeyFor(prisma, 'u1')).toBeNull()
    expect(userUpdateMany).not.toHaveBeenCalled()
  })
})

describe('replaceFeedKey', () => {
  it('stores a new key for an active account and returns it', async () => {
    userUpdateMany.mockResolvedValue({ count: 1 })

    const key = await replaceFeedKey(prisma, 'u1')

    expect(isFeedKey(key)).toBe(true)
    expect(key).not.toBe(KEY)
    expect(userUpdateMany).toHaveBeenCalledWith({ where: { id: 'u1', isActive: true }, data: { calendarFeedKey: key } })
  })

  it('gives nothing when there is no such active account', async () => {
    userUpdateMany.mockResolvedValue({ count: 0 })
    expect(await replaceFeedKey(prisma, 'gone')).toBeNull()
  })
})

describe('calendarEtag', () => {
  const body = (stamp: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a@aroundhere.live\r\nDTSTAMP:${stamp}\r\nSUMMARY:A\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`

  it('is a quoted hash of the calendar', () => {
    const withoutStamp = body('x').replace('DTSTAMP:x\r\n', '')
    expect(calendarEtag(body('x'))).toBe(`"${createHash('sha256').update(withoutStamp).digest('base64url')}"`)
  })

  it('does not change with the time the feed was built', () => {
    expect(calendarEtag(body('20261224T150000Z'))).toBe(calendarEtag(body('20261225T090000Z')))
  })

  it('changes when anything else does', () => {
    expect(calendarEtag(body('x'))).not.toBe(calendarEtag(body('x').replace('SUMMARY:A', 'SUMMARY:B')))
  })
})

describe('etagMatches', () => {
  it('matches the same tag, alone, in a list, or marked weak', () => {
    expect(etagMatches('"abc"', '"abc"')).toBe(true)
    expect(etagMatches('"x", "abc"', '"abc"')).toBe(true)
    expect(etagMatches('W/"abc"', '"abc"')).toBe(true)
    expect(etagMatches('*', '"abc"')).toBe(true)
  })

  it('does not match anything else', () => {
    expect(etagMatches(undefined, '"abc"')).toBe(false)
    expect(etagMatches('', '"abc"')).toBe(false)
    expect(etagMatches('"abd"', '"abc"')).toBe(false)
    expect(etagMatches('abc', '"abc"')).toBe(false)
  })
})

describe('calendarHeaders', () => {
  it('lets a venue feed be stored by anyone for fifteen minutes', () => {
    expect(calendarHeaders('iron-horse.ics', 'public')).toEqual({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="iron-horse.ics"',
      'Cache-Control': 'public, max-age=900',
      'X-Robots-Tag': 'noindex',
    })
  })

  it('keeps a personal feed out of every store', () => {
    expect(calendarHeaders('aroundhere-my-events.ics', 'private')).toMatchObject({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="aroundhere-my-events.ics"',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    })
  })

  it('writes only plain characters into the file name', () => {
    expect(calendarHeaders('bad"\r\nname.ics', 'public')['Content-Disposition']).toBe('inline; filename="badname.ics"')
  })
})
