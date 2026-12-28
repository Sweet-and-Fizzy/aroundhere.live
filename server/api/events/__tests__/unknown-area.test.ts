import { describe, it, expect, vi, beforeEach } from 'vitest'

// An area named by slug that this visitor may not see, or that does not exist,
// gives no events. It never means "every area".

const regionFindMany = vi.fn()
const eventFindMany = vi.fn()
const eventGroupBy = vi.fn()
const eventCount = vi.fn()

const prismaFake = {
  region: { findUnique: vi.fn(async () => null), findMany: regionFindMany },
  event: { findMany: eventFindMany, groupBy: eventGroupBy, count: eventCount },
  artist: { findMany: vi.fn(async () => []) },
  venue: { findMany: vi.fn(async () => []) },
  user: { findUnique: vi.fn(async () => null) },
  $queryRaw: vi.fn(async () => []),
  $queryRawUnsafe: vi.fn(async () => []),
}
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../services/recommendations', () => ({
  getUserProfile: async () => null,
  findCandidateEvents: async () => [],
  scoreEventsForUser: async () => [],
  rankRecommendations: () => [],
  rankByArea: () => [],
}))

let query: Record<string, string> = {}
let role: string | undefined

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('getUserSession', async () => (role ? { user: { id: 'u1', role } } : {}))
vi.stubGlobal('setHeader', vi.fn())
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

type Handler = (event: unknown) => Promise<Record<string, unknown>>
const listEvents = (await import('../index.get')).default as unknown as Handler
const facets = (await import('../facets.get')).default as unknown as Handler
const search = (await import('../../search/index.get')).default as unknown as Handler

const NOTHING = '"regionId":{"in":[]}'
const wheres = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.map(call => JSON.stringify(call[0].where))

beforeEach(() => {
  vi.clearAllMocks()
  query = {}
  role = undefined
  regionFindMany.mockResolvedValue([])
  eventFindMany.mockResolvedValue([])
  eventGroupBy.mockResolvedValue([])
  eventCount.mockResolvedValue(0)
})

describe.each([
  // Town counts leave the area out, as they do for every area filter
  ['the events list', listEvents, {}, 0],
  ['the facet counts', facets, {}, 1],
  ['the search', search, { q: 'jazz' }, 0],
])('%s', (_name, handler, base, withoutArea) => {
  it('looks up the named areas among those this visitor may see', async () => {
    query = { ...base, regions: 'nyc,pioneer-valley' }
    await handler({})
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ slug: { in: ['nyc', 'pioneer-valley'] }, isPublic: true })
  })

  it('looks them up among every area for staff', async () => {
    role = 'ADMIN'
    query = { ...base, regions: 'nyc' }
    await handler({})
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ slug: { in: ['nyc'] } })
  })

  it('keeps to the ones found when only some are', async () => {
    query = { ...base, regions: 'nyc,pioneer-valley' }
    regionFindMany.mockResolvedValue([{ id: 'pv' }])
    await handler({})
    const lists = wheres(eventFindMany)
    expect(lists.length).toBeGreaterThan(withoutArea)
    expect(lists.filter(where => !where.includes('"regionId":{"in":["pv"]}')).length).toBe(withoutArea)
  })

  it('names no area when the request names none', async () => {
    query = { ...base }
    await handler({})
    expect(regionFindMany).not.toHaveBeenCalled()
    expect(wheres(eventFindMany).some(where => where.includes('"regionId"'))).toBe(false)
  })
})

describe('when none of the named areas is found', () => {
  it('the events list is empty, not every area', async () => {
    query = { regions: 'berkshires' }
    await listEvents({})
    expect(eventFindMany).toHaveBeenCalled()
    expect(wheres(eventFindMany).every(where => where.includes(NOTHING))).toBe(true)
  })

  it('the search finds no events', async () => {
    query = { q: 'jazz', regions: 'berkshires' }
    await search({})
    expect(wheres(eventFindMany).every(where => where.includes(NOTHING))).toBe(true)
    expect(wheres(eventCount).every(where => where.includes(NOTHING))).toBe(true)
  })

  it('the venue, genre and kind counts are empty; towns are still offered, as for any area', async () => {
    query = { regions: 'berkshires' }
    await facets({})
    expect(wheres(eventGroupBy).every(where => where.includes(NOTHING))).toBe(true)
    expect(wheres(eventCount).every(where => where.includes(NOTHING))).toBe(true)
    const lists = wheres(eventFindMany)
    expect(lists.filter(where => where.includes(NOTHING)).length).toBe(lists.length - 1)
  })
})
