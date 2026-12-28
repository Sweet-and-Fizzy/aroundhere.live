import { describe, it, expect, vi, beforeEach } from 'vitest'

// Picks and favourite-artist events are only ever drawn from the areas they
// are asked for. With no area there is nothing to draw from, never "everywhere".

const queryRaw = vi.fn()
const eventFindMany = vi.fn()
const favoriteArtists = vi.fn()
const userFindUnique = vi.fn()
const none = vi.fn(async () => [])

const prismaFake = {
  $queryRaw: queryRaw,
  event: { findMany: eventFindMany },
  user: { findUnique: userFindUnique },
  userFavoriteArtist: { findMany: favoriteArtists },
  userFavoriteVenue: { findMany: none },
  userFavoriteGenre: { findMany: none },
  userFavoriteEventType: { findMany: none },
  userEventAttendance: { findMany: none },
}
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))

const { findCandidateEvents, findFavoriteArtistEvents, getUserProfile } = await import('../index')

const from = new Date('2026-12-23T12:00:00Z')
const to = new Date('2026-12-30T12:00:00Z')
const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isActive: true, isPublic: true }

/** The values bound into a tagged-template query, in order. */
function boundValues(call: unknown[]): unknown[] {
  return call.slice(1)
}

beforeEach(() => {
  vi.clearAllMocks()
  queryRaw.mockResolvedValue([])
  eventFindMany.mockResolvedValue([])
})

describe('findCandidateEvents', () => {
  it('finds nothing, and asks the database nothing, when there is no area', async () => {
    expect(await findCandidateEvents(from, to, [], 50, [], [])).toEqual([])
    expect(queryRaw).not.toHaveBeenCalled()
    expect(eventFindMany).not.toHaveBeenCalled()
  })

  it('keeps to the areas it is given', async () => {
    await findCandidateEvents(from, to, [], 50, ['pv'], [])
    expect(queryRaw).toHaveBeenCalledOnce()
    const sql = (queryRaw.mock.lastCall![0] as string[]).join('?')
    expect(sql).toContain('"regionId" = ANY(?)')
    expect(sql).toContain('WHERE "isPublic"')
    expect(boundValues(queryRaw.mock.lastCall!)).toContainEqual(['pv'])
  })

  it('keeps to the areas it is given when some events are excluded', async () => {
    await findCandidateEvents(from, to, ['e1'], 50, ['pv', 'ct'], [])
    const sql = (queryRaw.mock.lastCall![0] as string[]).join('?')
    expect(sql).toContain('"regionId" = ANY(?)')
    expect(boundValues(queryRaw.mock.lastCall!)).toContainEqual(['pv', 'ct'])
    expect(boundValues(queryRaw.mock.lastCall!)).toContainEqual(['e1'])
  })
})

describe('findFavoriteArtistEvents', () => {
  beforeEach(() => {
    favoriteArtists.mockResolvedValue([{ artistId: 'a1', artist: { name: 'Touring Band' } }])
  })

  it('finds nothing when the account has no area', async () => {
    expect(await findFavoriteArtistEvents('u1', from, to, [])).toEqual([])
    expect(eventFindMany).not.toHaveBeenCalled()
  })

  it("keeps to the account's areas, so a date in another city is left out", async () => {
    await findFavoriteArtistEvents('u1', from, to, ['pv', 'ct'])
    const where = eventFindMany.mock.lastCall![0].where
    expect(where.regionId).toEqual({ in: ['pv', 'ct'] })
    expect(where.region).toEqual({ isPublic: true })
    // Nothing waiting for review, and nothing private
    expect(where.reviewStatus).toBe('APPROVED')
    expect(where.OR).toEqual([{ eventType: null }, { eventType: { not: 'PRIVATE' } }])
  })
})

describe('an event a followed artist plays', () => {
  it('names them by id even when they are too far down the bill to be listed', async () => {
    favoriteArtists.mockResolvedValue([{ artistId: 'a4', artist: { name: 'Fourth' } }])
    eventFindMany.mockResolvedValue([{ id: 'e', title: 'E', eventArtists: ['a1', 'a2', 'a3', 'a4'].map(id => ({ artistId: id, artist: { id, name: id } })) }] as never)
    const [found] = await findFavoriteArtistEvents('u1', from, to, ['pv'])
    expect(found!.event.artists.map(a => a.id)).toEqual(['a1', 'a2', 'a3'])
    expect(found!.matchedArtistIds).toEqual(['a4'])
  })
})

describe('getUserProfile', () => {
  beforeEach(() => {
    queryRaw.mockResolvedValue([{ id: 'u1', regionId: 'stored', tasteProfileEmbedding: null, interestDescription: null }])
    favoriteArtists.mockResolvedValue([])
  })

  it("carries the account's area", async () => {
    userFindUnique.mockResolvedValue({ region: pv })
    expect((await getUserProfile('u1'))?.areaIds).toEqual(['pv'])
  })

  it('carries the areas it also follows, after its own', async () => {
    userFindUnique.mockResolvedValue({ region: pv, extraAreas: [{ region: { ...pv, id: 'boston', slug: 'boston' } }] })
    expect((await getUserProfile('u1'))?.areaIds).toEqual(['pv', 'boston'])
  })

  it('carries no area when the account points at a hidden region', async () => {
    userFindUnique.mockResolvedValue({ region: { ...pv, isPublic: false } })
    expect((await getUserProfile('u1'))?.areaIds).toEqual([])
  })

  it('carries no area when the account has none', async () => {
    userFindUnique.mockResolvedValue({ region: null })
    expect((await getUserProfile('u1'))?.areaIds).toEqual([])
  })
})
