import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SpotifyRateLimitError } from '../types'

interface Artist {
  id: string
  name: string
  hasMusicEvent: boolean
  hasUpcomingMusicEvent: boolean
}
interface Where {
  id?: { notIn: string[] }
  eventArtists: { some: { event: { isMusic: boolean; startsAt?: unknown } } }
}

let artists: Artist[] = []
let events: { title: string; description: string | null }[] = []
const matchArtist = vi.fn<(name: string) => Promise<unknown>>(async () => null)
const getPopularTracks = vi.fn<() => Promise<unknown[]>>(async () => [])
const update = vi.fn<(args: { data: { spotifyMatchStatus: string } }) => Promise<unknown>>(async () => ({}))
const sameName = async (name: string) => ({ artist: { id: 'sp', name }, confidence: 1 })

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    artist: {
      findMany: async ({ where, take }: { where: Where; take: number }) => {
        const event = where.eventArtists.some.event
        return artists
          .filter(a => (event.startsAt ? a.hasUpcomingMusicEvent : a.hasMusicEvent))
          .filter(a => event.isMusic && !where.id?.notIn.includes(a.id))
          .slice(0, take)
      },
      update,
    },
    event: { findMany: async () => events },
  },
}))
vi.mock('../index', () => ({ spotifyService: { isConfigured: () => true, matchArtist, getPopularTracks } }))

const { matchPendingArtists } = await import('../artist-matcher')

const artist = (name: string, hasMusicEvent: boolean, hasUpcomingMusicEvent = false): Artist => ({
  id: name,
  name,
  hasMusicEvent,
  hasUpcomingMusicEvent,
})

describe('matching pending artists on Spotify', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    matchArtist.mockImplementation(async () => null)
    getPopularTracks.mockImplementation(async () => [])
    events = []
  })

  it('matches artists playing soon before the backlog', async () => {
    artists = [artist('Old One', true), artist('Old Two', true), artist('Playing Friday', true, true)]
    const { results } = await matchPendingArtists(2)
    expect(results.map(r => r.artistName)).toEqual(['Playing Friday', 'Old One'])
  })

  it('leaves out people who only appear at non-music events', async () => {
    artists = [artist('Paula Poundstone', false), artist('Zyn', true)]
    const { results } = await matchPendingArtists(10)
    expect(results.map(r => r.artistName)).toEqual(['Zyn'])
  })

  it('stops at the first rate limit and leaves the rest pending', async () => {
    artists = [artist('One', true), artist('Two', true), artist('Three', true)]
    matchArtist.mockImplementationOnce(async () => null).mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(matchArtist).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ noMatch: 1, errors: 1, rateLimited: true })
  })

  it('keeps going after any other error', async () => {
    artists = [artist('One', true), artist('Two', true)]
    matchArtist.mockRejectedValueOnce(new Error('timeout'))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ noMatch: 1, errors: 1, rateLimited: false })
  })

  it('leaves an artist pending when the limit is reached while fetching tracks', async () => {
    artists = [artist('One', true), artist('Two', true)]
    matchArtist.mockImplementation(sameName)
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ autoMatched: 0, errors: 1, rateLimited: true })
  })

  it('sends a tribute act to review even when the name is the same', async () => {
    artists = [artist('Crush', true)]
    matchArtist.mockImplementation(sameName)
    events = [{ title: 'CRUSH: Dave Matthews Band Tribute', description: null }]
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data.spotifyMatchStatus).toBe('NEEDS_REVIEW')
  })

  it('still auto-matches the same name at an ordinary show', async () => {
    artists = [artist('Zyn', true)]
    matchArtist.mockImplementation(sameName)
    events = [{ title: 'Zyn', description: null }]
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data.spotifyMatchStatus).toBe('AUTO_MATCHED')
  })
})
