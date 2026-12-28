import { describe, it, expect, vi, beforeEach } from 'vitest'

// Chat keeps to the area it is given (the account's own, or the page's for a visitor)
// unless the person names a place themselves.

const eventFindMany = vi.fn()
const favoriteArtists = vi.fn()
const favoriteVenues = vi.fn()
const getUserProfile = vi.fn()
const findCandidateEvents = vi.fn()
const fetchMock = vi.fn()

const prismaFake = {
  event: { findMany: eventFindMany },
  userFavoriteArtist: { findMany: favoriteArtists },
  userFavoriteVenue: { findMany: favoriteVenues },
}
vi.mock('../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../services/recommendations', () => ({
  getUserProfile,
  findCandidateEvents,
  scoreEventsForUser: async () => [],
  rankRecommendations: () => [],
  rankByArea: () => [],
}))
vi.stubGlobal('fetch', fetchMock)

const { createChatTools } = await import('../tools')

const pv = { id: 'pv', slug: 'pioneer-valley' }
type Execute = (input: Record<string, unknown>, options: unknown) => Promise<Record<string, unknown>>
const options = { toolCallId: 't', messages: [] }

function tool(tools: ReturnType<typeof createChatTools>, name: keyof ReturnType<typeof createChatTools>): Execute {
  return tools[name].execute as unknown as Execute
}

function fetchedUrl(): URL {
  return new URL(fetchMock.mock.lastCall![0] as string)
}

beforeEach(() => {
  vi.clearAllMocks()
  fetchMock.mockResolvedValue({ json: async () => ({ events: [] }) })
  eventFindMany.mockResolvedValue([])
  favoriteArtists.mockResolvedValue([{ artistId: 'a1' }])
  favoriteVenues.mockResolvedValue([{ venueId: 'v1' }])
  findCandidateEvents.mockResolvedValue([])
  getUserProfile.mockResolvedValue({ areaIds: ['account-area'], tasteProfileEmbedding: [0.1], favoriteArtistIds: [], favoriteVenueIds: [], favoriteGenres: [], favoriteEventTypes: [] })
})

describe('search_events', () => {
  it('keeps a general search to the area', async () => {
    await tool(createChatTools(undefined, pv), 'search_events')({}, options)
    expect(fetchedUrl().searchParams.get('regions')).toBe('pioneer-valley')
  })

  it('keeps a keyword search to the area', async () => {
    await tool(createChatTools(undefined, pv), 'search_events')({ q: 'jazz' }, options)
    expect(fetchedUrl().pathname).toBe('/api/search')
    expect(fetchedUrl().searchParams.get('regions')).toBe('pioneer-valley')
  })

  it.each([
    ['a city', { city: 'Boston' }],
    ['a state', { state: 'NY' }],
    ['a venue', { venueIds: ['v9'] }],
  ])('looks wherever the person asks when they name %s', async (_label, input) => {
    await tool(createChatTools(undefined, pv), 'search_events')(input, options)
    expect(fetchedUrl().searchParams.has('regions')).toBe(false)
  })
})

describe('get_personalized_recommendations', () => {
  it('picks from the area it is given', async () => {
    await tool(createChatTools('u1', pv), 'get_personalized_recommendations')({}, options)
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['pv'])
  })

  it('picks from every area the account follows', async () => {
    await tool(createChatTools('u1', pv, ['pv', 'boston']), 'get_personalized_recommendations')({}, options)
    expect(findCandidateEvents.mock.lastCall![4]).toEqual(['pv', 'boston'])
    await tool(createChatTools('u1', pv, ['pv', 'boston']), 'get_events_from_favorites')({}, options)
    expect(eventFindMany.mock.lastCall![0].where.OR[0]).toMatchObject({ regionId: { in: ['pv', 'boston'] } })
  })

  it('picks nothing, and says why, when there is no area', async () => {
    const result = await tool(createChatTools('u1', null), 'get_personalized_recommendations')({}, options)
    expect(findCandidateEvents).not.toHaveBeenCalled()
    expect(result.events).toEqual([])
    expect(result.message).toContain('/choose-area')
  })
})

describe('get_events_from_favorites', () => {
  it("keeps favourite artists' shows to the area, and favourite venues wherever they are", async () => {
    await tool(createChatTools('u1', pv), 'get_events_from_favorites')({}, options)
    expect(eventFindMany.mock.lastCall![0].where.OR).toEqual([
      { regionId: { in: ['pv'] }, eventArtists: { some: { artistId: { in: ['a1'] } } } },
      { venueId: { in: ['v1'] } },
    ])
  })

  it('asks an account with no area to choose one, and looks nothing up', async () => {
    for (const input of [{}, { type: 'artists' }, { type: 'venues' }]) {
      const result = await tool(createChatTools('u1', null), 'get_events_from_favorites')(input, options)
      expect(result.events).toEqual([])
      expect(result.message).toContain('/choose-area')
    }
    expect(eventFindMany).not.toHaveBeenCalled()
  })
})

describe('search_events for someone signed in with no area', () => {
  it('asks them to choose one instead of searching everywhere', async () => {
    const result = await tool(createChatTools('u1', null), 'search_events')({ q: 'jazz', city: 'Boston' }, options)
    expect(result.events).toEqual([])
    expect(result.message).toContain('/choose-area')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still searches everywhere for a visitor on a page with no area', async () => {
    await tool(createChatTools(undefined, null), 'search_events')({}, options)
    expect(fetchMock).toHaveBeenCalledOnce()
  })
})
