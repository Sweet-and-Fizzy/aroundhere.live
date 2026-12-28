import { describe, it, expect, vi, beforeEach } from 'vitest'

// "For you" on the site uses the area on the page and, where there is none,
// the account's area. Related events stay in the event's own area.

const regionFindUnique = vi.fn()
const regionFindMany = vi.fn()
const userFindUnique = vi.fn()
const eventGroupBy = vi.fn()
const eventCount = vi.fn()
const setHeader = vi.fn()
const eventFindFirst = vi.fn()
const eventFindMany = vi.fn()
const queryRaw = vi.fn()
const queryRawUnsafe = vi.fn()
const getUserProfile = vi.fn()
const findCandidateEvents = vi.fn()

const prismaFake = {
  region: { findUnique: regionFindUnique, findMany: regionFindMany },
  event: { findFirst: eventFindFirst, findMany: eventFindMany, groupBy: eventGroupBy, count: eventCount },
  user: { findUnique: userFindUnique },
  $queryRaw: queryRaw,
  $queryRawUnsafe: queryRawUnsafe,
}
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../services/recommendations', () => ({
  getUserProfile,
  findCandidateEvents,
  scoreEventsForUser: async () => [],
  rankRecommendations: () => [],
  rankByArea: () => [],
}))

let query: Record<string, string> = {}
let eventId = 'e1'

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('getRouterParam', () => eventId)
vi.stubGlobal('getUserSession', async () => ({ user: { id: 'u1', role: 'USER' } }))
vi.stubGlobal('setHeader', setHeader)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

type Handler = (event: unknown) => Promise<Record<string, unknown>>
const listEvents = (await import('../index.get')).default as unknown as Handler
const facets = (await import('../facets.get')).default as unknown as Handler
const myPicks = (await import('../../user/recommendations.get')).default as unknown as Handler
const related = (await import('../[id]/related.get')).default as unknown as Handler

const profile = { id: 'u1', areaIds: ['account-area', 'also-followed'], tasteProfileEmbedding: [0.1], favoriteArtistIds: ['a1'], favoriteVenueIds: [], favoriteGenres: [], favoriteEventTypes: [] }

beforeEach(() => {
  vi.clearAllMocks()
  query = {}
  eventId = 'e1'
  getUserProfile.mockResolvedValue(profile)
  findCandidateEvents.mockResolvedValue([])
  regionFindUnique.mockResolvedValue({ timezone: 'America/New_York' })
  regionFindMany.mockResolvedValue([])
  eventFindMany.mockResolvedValue([])
  eventGroupBy.mockResolvedValue([])
  eventCount.mockResolvedValue(0)
  queryRaw.mockResolvedValue([])
  userFindUnique.mockResolvedValue({ region: pv })
})

const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isActive: true, isPublic: true }
const usable = { isActive: true, isPublic: true, slug: { not: 'other' } }

/** Every condition, however deeply nested, that a where clause carries. */
function flatten(where: unknown): string {
  return JSON.stringify(where)
}

describe('"For you" in the events list', () => {
  it('uses the areas chosen on the page', async () => {
    query = { myEvents: 'recommended', regions: 'southern-vermont,pioneer-valley' }
    regionFindMany.mockResolvedValue([{ id: 'vt' }, { id: 'pv' }])
    await listEvents({})
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ AND: [usable, { slug: { in: ['southern-vermont', 'pioneer-valley'] } }] })
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['vt', 'pv'])
  })

  it('uses the region the page is in when no areas are chosen', async () => {
    query = { myEvents: 'recommended', regionId: 'page-region' }
    regionFindMany.mockResolvedValue([{ id: 'page-region' }])
    await listEvents({})
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ AND: [usable, { id: 'page-region' }] })
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['page-region'])
  })

  it("falls back to the account's area when the page names a hidden, retired or unknown region", async () => {
    query = { myEvents: 'recommended', regionId: 'hidden-region', regions: 'boston' }
    regionFindMany.mockResolvedValue([])
    await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['account-area', 'also-followed'])
  })

  it("uses the account's area when the page has none", async () => {
    query = { myEvents: 'recommended' }
    await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['account-area', 'also-followed'])
  })

  it('shows no picks when neither the page nor the account has an area', async () => {
    query = { myEvents: 'recommended' }
    getUserProfile.mockResolvedValue({ ...profile, areaIds: [] })
    const result = await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual([])
    expect(result.events).toEqual([])
  })
})

describe('picks for the account', () => {
  it("come from the account's area", async () => {
    await myPicks({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['account-area', 'also-followed'])
  })

  it('are empty, with a prompt to choose, when the account has no area', async () => {
    getUserProfile.mockResolvedValue({ ...profile, areaIds: [] })
    const result = await myPicks({})
    expect(findCandidateEvents).not.toHaveBeenCalled()
    expect(result.recommendations).toEqual([])
    expect(result.message).toBe('Choose your area to see picks.')
  })
})

describe('related events', () => {
  beforeEach(() => {
    eventFindFirst.mockResolvedValue({ id: 'e1' })
    queryRawUnsafe.mockResolvedValue([])
    eventFindMany.mockResolvedValue([])
  })

  it("stay in the event's own area", async () => {
    queryRaw.mockResolvedValue([{ id: 'e1', embedding: '[0.1]', venueId: 'v1', regionId: 'pv' }])
    await related({})
    const [sql, ...values] = queryRawUnsafe.mock.lastCall! as [string, ...unknown[]]
    expect(sql).toContain('e."regionId" = $3')
    expect(sql).toContain('WHERE "isPublic"')
    expect(values).toEqual(['e1', 7, 'pv'])
  })

  it("stay in the event's own area when it has no embedding to compare", async () => {
    queryRaw.mockResolvedValue([{ id: 'e1', embedding: null, venueId: null, regionId: 'pv' }])
    await related({})
    expect(eventFindMany.mock.lastCall![0].where).toMatchObject({ regionId: 'pv', region: { isPublic: true } })
  })

  it('say whether the time is known, and give the type and town, for the cards', async () => {
    queryRaw.mockResolvedValue([{ id: 'e1', embedding: '[0.1]', venueId: 'v1', regionId: 'pv' }])
    queryRawUnsafe.mockResolvedValue([{ id: 'r1', title: 'R', slug: 'r', imageUrl: null, startsAt: new Date(), startTimeUnknown: true, eventType: 'MUSIC', coverCharge: null, canonicalGenres: [], venueId: 'v2', venueName: 'Hall', venueSlug: 'hall', venueCity: 'Easthampton', similarity: 0.9 }])
    const result = await related({}) as { events: Array<Record<string, unknown>> }
    expect(result.events[0]).toMatchObject({ startTimeUnknown: true, eventType: 'MUSIC', venue: { city: 'Easthampton' } })
  })

  it('give the same for cards from the same venue', async () => {
    queryRaw.mockResolvedValue([{ id: 'e1', embedding: null, venueId: 'v1', regionId: 'pv' }])
    await related({})
    const select = eventFindMany.mock.lastCall![0].select
    expect(select).toMatchObject({ startTimeUnknown: true, eventType: true, venue: { select: { city: true } } })
  })
})

describe('the "my favorite artists" and "my genres" switches', () => {
  const switches = { favoriteArtistIds: 'a1', favoriteGenres: 'folk', favoritesOnly: 'true' }

  it("keep to the account's area when no region is chosen on the page", async () => {
    query = { ...switches }
    await listEvents({})
    const where = flatten(eventFindMany.mock.calls[0]![0].where)
    expect(where).toContain('{"regionId":{"in":["pv"]},"eventArtists":{"some":{"artistId":{"in":["a1"]}}}}')
    expect(where).toContain('{"regionId":{"in":["pv"]},"canonicalGenres":{"hasSome":["folk"]}}')
  })

  it('are not stored by a shared cache, since the answer depends on the account', async () => {
    query = { ...switches }
    await listEvents({})
    expect(setHeader.mock.lastCall!.slice(1)).toEqual(['Cache-Control', 'private, no-store'])
  })

  it('match no artist or genre for an account with no area', async () => {
    query = { ...switches }
    userFindUnique.mockResolvedValue({ region: { ...pv, isPublic: false } })
    await listEvents({})
    expect(flatten(eventFindMany.mock.calls[0]![0].where)).toContain('{"regionId":{"in":[]},"eventArtists"')
  })

  it('use the regions chosen on the page when there are any, without reading the account', async () => {
    query = { ...switches, regions: 'hartford' }
    regionFindMany.mockResolvedValue([{ id: 'ct' }])
    await listEvents({})
    const where = flatten(eventFindMany.mock.calls[0]![0].where)
    expect(where).toContain('{"regionId":{"in":["ct"]}}')
    expect(where).toContain('{"eventArtists":{"some":{"artistId":{"in":["a1"]}}}}')
    expect(userFindUnique).not.toHaveBeenCalled()
  })

  it("keep the counts beside each filter to the account's area as well", async () => {
    query = { ...switches }
    await facets({})
    expect(eventGroupBy).toHaveBeenCalled()
    for (const call of eventGroupBy.mock.calls) {
      expect(flatten(call[0].where)).toContain('{"regionId":{"in":["pv"]},"eventArtists"')
    }
    expect(setHeader.mock.lastCall!.slice(1)).toEqual(['Cache-Control', 'private, no-store'])
  })
})
