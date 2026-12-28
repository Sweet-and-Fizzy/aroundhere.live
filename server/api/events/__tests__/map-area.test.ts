import { describe, it, expect, vi, beforeEach } from 'vitest'

// A map area narrows the events list, the filter counts and the search to the
// venues inside it, with the same rule on hidden regions as any other request.

const regionFindUnique = vi.fn()
const regionFindMany = vi.fn()
const venueFindMany = vi.fn()
const artistFindMany = vi.fn()
const userFindUnique = vi.fn()
const eventGroupBy = vi.fn()
const eventCount = vi.fn()
const eventFindMany = vi.fn()
const queryRaw = vi.fn()
const setHeader = vi.fn()
const getUserProfile = vi.fn()
const findCandidateEvents = vi.fn()
const scoreEventsForUser = vi.fn()

const prismaFake = {
  region: { findUnique: regionFindUnique, findMany: regionFindMany },
  venue: { findMany: venueFindMany },
  artist: { findMany: artistFindMany },
  event: { findMany: eventFindMany, groupBy: eventGroupBy, count: eventCount },
  user: { findUnique: userFindUnique },
  $queryRaw: queryRaw,
}
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../services/recommendations', () => ({ getUserProfile, findCandidateEvents, scoreEventsForUser }))

let query: Record<string, unknown> = {}
let role = 'USER'

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('getUserSession', async () => ({ user: { id: 'u1', role } }))
vi.stubGlobal('setHeader', setHeader)
vi.stubGlobal('createError', (e: { statusCode: number; message?: string }) => Object.assign(new Error(e.message ?? 'error'), e))

type Handler = (event: unknown) => Promise<Record<string, unknown>>
const listEvents = (await import('../index.get')).default as unknown as Handler
const facets = (await import('../facets.get')).default as unknown as Handler
const search = (await import('../../search/index.get')).default as unknown as Handler

// What the venue lookup is given back: the handler decides which are inside
const venues = [
  { id: 'inside', regionId: 'pv', latitude: 42.5, longitude: -72.5 },
  { id: 'on-the-edge', regionId: 'berkshires', latitude: 43, longitude: -73 },
  { id: 'outside', regionId: 'pv', latitude: 41, longitude: -72.5 },
]
const BOUNDS = '42,-73,43,-72'
const inMap = { venueId: { in: ['inside', 'on-the-edge'] } }
const PUBLIC = { region: { isPublic: true } }

function conditionsOf(call: unknown[] | undefined): unknown[] {
  return ((call![0] as { where: { AND: unknown[] } }).where.AND)
}

beforeEach(() => {
  vi.clearAllMocks()
  query = {}
  role = 'USER'
  regionFindUnique.mockResolvedValue({ timezone: 'America/New_York' })
  regionFindMany.mockResolvedValue([])
  venueFindMany.mockResolvedValue(venues)
  artistFindMany.mockResolvedValue([])
  eventFindMany.mockResolvedValue([])
  eventGroupBy.mockResolvedValue([])
  eventCount.mockResolvedValue(0)
  queryRaw.mockResolvedValue([])
  userFindUnique.mockResolvedValue({ region: null })
})

describe('the venues in a map area', () => {
  it('are looked up among venues with coordinates that this visitor may see', async () => {
    query = { mapBounds: BOUNDS }
    await listEvents({})
    expect(venueFindMany).toHaveBeenCalledOnce()
    expect(venueFindMany.mock.lastCall![0].where).toEqual({
      isActive: true,
      latitude: { not: null },
      longitude: { not: null },
      ...PUBLIC,
    })
  })

  it('include hidden regions only for someone allowed to see them', async () => {
    query = { mapBounds: BOUNDS }
    role = 'ADMIN'
    await listEvents({})
    expect(venueFindMany.mock.lastCall![0].where).toEqual({ isActive: true, latitude: { not: null }, longitude: { not: null } })
  })

  it('are not looked up when no map area is given', async () => {
    await listEvents({})
    expect(venueFindMany).not.toHaveBeenCalled()
  })
})

describe('the events list with a map area', () => {
  it('lists events at the venues inside it, edges included, and still only public regions', async () => {
    query = { mapBounds: BOUNDS }
    await listEvents({})
    const conditions = conditionsOf(eventFindMany.mock.calls[0])
    expect(conditions).toContainEqual(inMap)
    expect(conditions).toContainEqual(PUBLIC)
  })

  it('goes by distance for a radius', async () => {
    query = { mapNear: '42.5,-72.5,5' }
    await listEvents({})
    expect(conditionsOf(eventFindMany.mock.calls[0])).toContainEqual({ venueId: { in: ['inside'] } })
  })

  it('lists nothing for an area with no venues', async () => {
    query = { mapBounds: '10,10,11,11' }
    await listEvents({})
    expect(conditionsOf(eventFindMany.mock.calls[0])).toContainEqual({ venueId: { in: [] } })
  })

  it.each(['nonsense', '', '43,-73,42,-72', '42,-73,43'])('refuses a malformed area (%j) without asking for any events', async (mapBounds) => {
    query = { mapBounds }
    await expect(listEvents({})).rejects.toMatchObject({ statusCode: 400 })
    expect(eventFindMany).not.toHaveBeenCalled()
    expect(eventCount).not.toHaveBeenCalled()
  })

  it('keeps saved shows to the map area', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'going' }
    await listEvents({})
    const conditions = conditionsOf(eventFindMany.mock.calls[0])
    expect(conditions).toContainEqual(inMap)
    expect(conditions).toContainEqual({ userAttendance: { some: { userId: 'u1', status: 'GOING' } } })
  })

  it("keeps favorite artists to the map area, not the account's area", async () => {
    query = { mapBounds: BOUNDS, favoriteArtistIds: 'a1', favoritesOnly: 'true' }
    await listEvents({})
    const conditions = conditionsOf(eventFindMany.mock.calls[0])
    expect(conditions).toContainEqual(inMap)
    expect(conditions).toContainEqual({ OR: [{ eventArtists: { some: { artistId: { in: ['a1'] } } } }] })
    // The account's area was never asked for
    expect(userFindUnique).not.toHaveBeenCalled()
  })
})

describe('"For you" with a map area', () => {
  // A candidate event, before scoring
  const pick = (id: string, venueId: string | null) => (
    { id, title: id, slug: id, startsAt: new Date('2027-01-01'), venue: venueId ? { id: venueId } : null, artists: [] })

  beforeEach(() => {
    getUserProfile.mockResolvedValue({ id: 'u1', areaIds: ['account-area'] })
    regionFindMany.mockResolvedValue([{ id: 'pv' }, { id: 'berkshires' }])
    findCandidateEvents.mockResolvedValue([])
    scoreEventsForUser.mockImplementation(async (candidates: unknown[]) => candidates.map(event => ({ event, score: 0.9, reasons: [] })))
  })

  it("looks in the areas of the map's venues, not the account's area", async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended' }
    await listEvents({})
    expect(regionFindMany.mock.lastCall![0].where).toEqual({
      AND: [{ isActive: true, isPublic: true, slug: { not: 'other' } }, { id: { in: ['pv', 'berkshires'] } }],
    })
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['pv', 'berkshires'])
  })

  it('keeps only picks at venues inside the map area', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended' }
    findCandidateEvents.mockResolvedValue([pick('a', 'inside'), pick('b', 'outside'), pick('c', null), pick('d', 'on-the-edge')])
    const result = await listEvents({})
    expect((result.events as Array<{ id: string }>).map(e => e.id)).toEqual(['a', 'd'])
  })

  it('has no picks for an empty map area, whatever the account area', async () => {
    query = { mapBounds: '10,10,11,11', myEvents: 'recommended' }
    regionFindMany.mockResolvedValue([])
    const result = await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual([])
    expect(result.events).toEqual([])
  })
})

describe('the filter counts with a map area', () => {
  it('count only events at the venues inside it, for every kind of count', async () => {
    query = { mapBounds: BOUNDS }
    await facets({})
    expect(eventGroupBy.mock.calls.length).toBeGreaterThan(0)
    for (const call of [...eventGroupBy.mock.calls, ...eventFindMany.mock.calls]) {
      expect(conditionsOf(call)).toContainEqual(inMap)
      expect(conditionsOf(call)).toContainEqual(PUBLIC)
    }
  })

  it('refuses a malformed area', async () => {
    query = { mapNear: '42.5,-72.5' }
    await expect(facets({})).rejects.toMatchObject({ statusCode: 400 })
    expect(eventGroupBy).not.toHaveBeenCalled()
  })
})

describe('the search with a map area', () => {
  it('finds only events at the venues inside it, in the count of all results too', async () => {
    query = { q: 'jazz', mapBounds: BOUNDS }
    await search({})
    const where = JSON.stringify(eventFindMany.mock.lastCall![0].where)
    expect(where).toContain(JSON.stringify(inMap))
    expect(where).toContain(JSON.stringify(PUBLIC).slice(1, -1))
    expect(JSON.stringify(eventCount.mock.lastCall![0].where)).toContain(JSON.stringify(inMap))
  })

  it('refuses a malformed area', async () => {
    query = { q: 'jazz', mapBounds: '1,2,3' }
    await expect(search({})).rejects.toMatchObject({ statusCode: 400 })
    expect(eventFindMany).not.toHaveBeenCalled()
  })

  it('is unchanged without one', async () => {
    query = { q: 'jazz' }
    await search({})
    expect(venueFindMany).toHaveBeenCalledOnce() // the venues matching the words
    expect(JSON.stringify(eventFindMany.mock.lastCall![0].where)).not.toContain('"venueId"')
  })
})

describe('the venue lookup in every handler', () => {
  const seen = { isActive: true, latitude: { not: null }, longitude: { not: null } }

  it.each([
    ['the filter counts', () => facets({}), {}],
    ['the search', () => search({}), { q: 'jazz' }],
  ])('%s: is kept to venues this visitor may see', async (_name, run, extra) => {
    query = { ...extra, mapBounds: BOUNDS }
    await run()
    const lookups = venueFindMany.mock.calls.map(call => call[0].where).filter(where => 'latitude' in where)
    expect(lookups).toEqual([{ ...seen, ...PUBLIC }])
  })

  it.each([
    ['the filter counts', () => facets({}), {}],
    ['the search', () => search({}), { q: 'jazz' }],
  ])('%s: includes hidden regions only for someone allowed to see them', async (_name, run, extra) => {
    query = { ...extra, mapBounds: BOUNDS }
    role = 'MODERATOR'
    await run()
    const lookups = venueFindMany.mock.calls.map(call => call[0].where).filter(where => 'latitude' in where)
    expect(lookups).toEqual([seen])
  })
})

describe('a refused map area is not an answer to keep', () => {
  const madePublic = () => setHeader.mock.calls.some(call => call[1] === 'Cache-Control' && String(call[2]).includes('public'))

  it.each([
    ['the events list', () => listEvents({})],
    ['the filter counts', () => facets({})],
  ])('%s: the 400 is never marked for a shared cache', async (_name, run) => {
    query = { mapBounds: 'x' }
    await expect(run()).rejects.toMatchObject({ statusCode: 400 })
    expect(madePublic()).toBe(false)
  })

  it('a good one is still cacheable by its address', async () => {
    query = { mapBounds: BOUNDS }
    await listEvents({})
    expect(madePublic()).toBe(true)
    setHeader.mockClear()
    await facets({})
    expect(madePublic()).toBe(true)
  })
})

describe('"For you" with a map area and other places', () => {
  const pick = (id: string, venueId: string, city: string) => (
    { id, title: id, slug: id, startsAt: new Date('2027-01-01'), venue: { id: venueId, city }, artists: [] })
  const picked = async () => ((await listEvents({})).events as Array<{ id: string }>).map(e => e.id)

  beforeEach(() => {
    getUserProfile.mockResolvedValue({ id: 'u1', areaIds: ['account-area'] })
    scoreEventsForUser.mockImplementation(async (candidates: unknown[]) => candidates.map(event => ({ event, score: 0.9, reasons: [] })))
    findCandidateEvents.mockResolvedValue([pick('a', 'inside', 'Northampton'), pick('d', 'on-the-edge', 'Lenox')])
    // Whatever is asked for is usable
    regionFindMany.mockImplementation(async ({ where }: { where: { AND: [unknown, { id?: { in: string[] } | string, slug?: { in: string[] } }] } }) => {
      const which = where.AND[1]
      if (which.slug) return which.slug.in.map(slug => ({ id: slug === 'in-the-berkshires' ? 'berkshires' : slug }))
      return (typeof which.id === 'string' ? [which.id] : which.id!.in).map(id => ({ id }))
    })
  })

  it('areas named beside the map are kept to: only the areas in both', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended', regions: 'in-the-berkshires' }
    await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['berkshires'])
  })

  it('an area named beside the map that the map does not reach gives no picks, not the map\'s', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended', regions: 'boston' }
    await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual([])
  })

  it('a hidden or unknown area named beside the map gives no picks either', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended', regions: 'other' }
    regionFindMany.mockImplementation(async ({ where }: { where: { AND: [unknown, { slug?: unknown, id?: { in: string[] } }] } }) =>
      (where.AND[1].slug ? [] : where.AND[1].id!.in.map(id => ({ id }))))
    await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual([])
  })

  it('the region the page is in is kept to as well', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended', regionId: 'pv' }
    await listEvents({})
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['pv'])
  })

  it('venues named beside the map are kept to', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended', venueIds: 'on-the-edge,elsewhere' }
    expect(await picked()).toEqual(['d'])
    query = { mapBounds: BOUNDS, myEvents: 'recommended', venueId: 'inside' }
    expect(await picked()).toEqual(['a'])
    query = { mapBounds: BOUNDS, myEvents: 'recommended', venueIds: 'nope' }
    expect(await picked()).toEqual([])
  })

  it('towns named beside the map are kept to', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended', cities: 'Lenox' }
    expect(await picked()).toEqual(['d'])
  })

  it('with no other place given, the whole map area', async () => {
    query = { mapBounds: BOUNDS, myEvents: 'recommended' }
    expect(await picked()).toEqual(['a', 'd'])
  })
})

describe('"For you" with a kind of event chosen', () => {
  it('keeps to that kind', async () => {
    getUserProfile.mockResolvedValue({ id: 'u1', areaIds: ['pv'], favoriteEventTypes: ['GAMES'] })
    const candidate = (id: string, eventType: string, isMusic: boolean) => (
      { id, title: id, slug: id, startsAt: new Date('2027-01-01'), venue: null, artists: [], eventType, isMusic })
    findCandidateEvents.mockResolvedValue([candidate('folk', 'MUSIC', true), candidate('trivia', 'GAMES', false)])
    scoreEventsForUser.mockImplementation(async (list: unknown[]) => list.map(event => ({ event, score: 0.9, reasons: [] })))
    const ids = async (filters: Record<string, unknown>) => {
      query = { myEvents: 'recommended', ...filters }
      return ((await listEvents({})).events as Array<{ id: string }>).map(e => e.id)
    }
    expect(await ids({ musicOnly: 'true' })).toEqual(['folk'])
    expect(await ids({ eventTypes: 'GAMES' })).toEqual(['trivia'])
    expect(await ids({ musicOnly: 'false' })).toEqual(['folk', 'trivia'])
  })
})
