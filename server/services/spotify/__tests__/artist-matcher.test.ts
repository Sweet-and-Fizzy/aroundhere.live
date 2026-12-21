import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SpotifyRateLimitError, SpotifyReleasesUnavailableError } from '../types'

interface Artist {
  id: string
  name: string
  hasMusicEvent: boolean
  hasUpcomingMusicEvent: boolean
}
interface Matched {
  id: string
  name: string
  spotifyId: string
  spotifyName: string
  inPlaylist: boolean
  playingSoon: boolean
}
interface Where {
  id?: { notIn: string[] }
  spotifyTracksById?: boolean
  spotifyPlaylistTracks?: unknown
  OR?: unknown
  eventArtists: { some: { event: { isMusic: boolean; startsAt?: unknown } } }
}

let artists: Artist[] = []
let matched: Matched[] = []
let calls = 0
let events: { title: string; description: string | null }[] = []
const matchArtist = vi.fn<(name: string) => Promise<unknown>>(async () => null)
const getPopularTracks = vi.fn<() => Promise<unknown[]>>(async () => [])
const update = vi.fn<(args: {
  where: { id: string }
  data: {
    spotifyMatchStatus: string
    spotifyTracksById?: boolean
    spotifyPopularTracks?: unknown
    spotifyTracksUpdatedAt?: Date | null
  }
}) => Promise<unknown>>(async () => ({}))
const sameName = async (name: string) => ({ artist: { id: 'sp', name }, confidence: 1 })

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    artist: {
      findMany: async ({ where, take }: { where: Where; take: number }) => {
        if (where.OR) return matched.slice(0, take)
        if (where.spotifyTracksById === false) {
          return matched
            .filter(a => (where.spotifyPlaylistTracks ? a.inPlaylist : a.playingSoon))
            .filter(a => !where.id?.notIn.includes(a.id))
            .slice(0, take)
        }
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
vi.mock('../index', () => ({
  spotifyService: {
    isConfigured: () => true,
    matchArtist: (name: string) => (calls++, matchArtist(name)),
    getPopularTracks: (...args: unknown[]) => (calls++, getPopularTracks(...(args as []))),
    get callCount() {
      return calls
    },
  },
}))

const { matchPendingArtists, refreshPopularTracks } = await import('../artist-matcher')

const approved = (name: string, inPlaylist: boolean, playingSoon = true): Matched => ({
  id: name,
  name,
  spotifyId: `sp-${name}`,
  spotifyName: name,
  inPlaylist,
  playingSoon,
})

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
    matched = []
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

  it('clears the old songs when a new match is saved without its songs', async () => {
    artists = [artist('One', true)]
    matchArtist.mockImplementation(sameName)
    getPopularTracks.mockRejectedValue(new Error('timeout'))
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data).toMatchObject({
      spotifyPopularTracks: [],
      spotifyTracksUpdatedAt: null,
      spotifyTracksById: false,
    })
  })

  it('saves a new match with the songs found so far when the releases lookup is refused', async () => {
    artists = [artist('Katie Porter', true, true)]
    matchArtist.mockImplementation(sameName)
    getPopularTracks.mockRejectedValue(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'Timebending', uri: 'own-song', durationMs: 1 }]))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ autoMatched: 1, songsWaiting: 1, errors: 0, rateLimited: false })
    // Not marked complete, so the nightly re-pick fills the rest in
    expect(update.mock.calls[0]![0].data).toMatchObject({
      spotifyMatchStatus: 'AUTO_MATCHED',
      spotifyPopularTracks: [{ uri: 'own-song' }],
      spotifyTracksById: false,
      spotifyTracksUpdatedAt: null,
    })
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

describe('re-picking songs that were chosen by name', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    matchArtist.mockImplementation(async () => null)
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
    artists = []
    matched = []
    events = []
  })

  const repicked = () => getPopularTracks.mock.calls.map(call => (call as unknown[])[2])

  it('starts with artists whose songs are in a playlist now', async () => {
    matched = [approved('Playing In March', false), approved('In Playlist', true)]
    const result = await matchPendingArtists(10)
    expect(repicked()).toEqual(['In Playlist', 'Playing In March'])
    expect(result.songsRepicked).toBe(2)
  })

  it('counts artists left with no songs of their own', async () => {
    matched = [approved('Has Songs', true), approved('Only Shared A Name', true)]
    getPopularTracks.mockImplementationOnce(async () => [{ uri: 'own-song' }]).mockImplementationOnce(async () => [])
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ songsRepicked: 2, repickedEmpty: 1 })
  })

  it('records that the new songs were chosen by artist ID', async () => {
    matched = [approved('Katie Porter', true)]
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0]).toMatchObject({
      where: { id: 'Katie Porter' },
      data: { spotifyPopularTracks: [{ uri: 'own-song' }], spotifyTracksById: true },
    })
  })

  it('comes after new artists playing soon and before the backlog', async () => {
    artists = [artist('Backlog', true), artist('New And Playing Friday', true, true)]
    matched = [approved('In Playlist', true)]
    const order: string[] = []
    matchArtist.mockImplementation(async (name) => (order.push(`match ${name}`), null))
    getPopularTracks.mockImplementation(async (...args: unknown[]) => (order.push(`songs ${args[2]}`), []))
    await matchPendingArtists(10)
    expect(order).toEqual(['match New And Playing Friday', 'songs In Playlist', 'match Backlog'])
  })

  it('carries on past artists whose songs need the refused releases lookup', async () => {
    matched = [approved('Needs Releases', true), approved('Search Is Enough', true)]
    getPopularTracks
      .mockRejectedValueOnce(new SpotifyReleasesUnavailableError([]))
      .mockImplementationOnce(async () => [{ uri: 'own-song' }])
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ songsRepicked: 1, songsWaiting: 1, errors: 0, rateLimited: false })
  })

  it('dates the attempt for a waiting artist without touching its songs, so it goes to the back of the queue', async () => {
    matched = [approved('Needs Releases', true)]
    getPopularTracks.mockRejectedValueOnce(new SpotifyReleasesUnavailableError([]))
    await matchPendingArtists(10)
    expect(update).toHaveBeenCalledTimes(1)
    const { data } = update.mock.calls[0]![0]
    expect(data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
    expect(data).not.toHaveProperty('spotifyPopularTracks')
    expect(data).not.toHaveProperty('spotifyTracksById')
  })

  it('keeps the songs found so far, and leaves the artist queued for the rest', async () => {
    matched = [approved('Half Found', true)]
    getPopularTracks.mockRejectedValueOnce(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'One', uri: 'own-song', durationMs: 1 }]))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ songsRepicked: 0, songsWaiting: 1 })
    const { data } = update.mock.calls[0]![0]
    expect(data).toMatchObject({ spotifyPopularTracks: [{ uri: 'own-song' }], spotifyTracksById: false })
    expect(data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
  })

  it('leaves the stored songs alone when Spotify fails, and carries on', async () => {
    matched = [approved('Fails', true), approved('Works', true)]
    getPopularTracks.mockRejectedValueOnce(new Error('timeout'))
    const result = await matchPendingArtists(10)
    const [failed, worked] = update.mock.calls.map(call => call[0])
    expect(failed!.where.id).toBe('Fails')
    expect(failed!.data).not.toHaveProperty('spotifyPopularTracks')
    expect(failed!.data).not.toHaveProperty('spotifyTracksById')
    expect(worked!.where.id).toBe('Works')
    expect(result).toMatchObject({ songsRepicked: 1, errors: 1, rateLimited: false })
  })

  it('notes the failed attempt, so an artist that keeps failing goes to the back of the queue', async () => {
    matched = [approved('Deleted On Spotify', true)]
    getPopularTracks.mockRejectedValueOnce(new Error('404'))
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
  })

  it('does not report the budget as reached when nothing was left to do', async () => {
    matched = [approved('One', true), approved('Two', true)]
    const result = await matchPendingArtists(10, 2)
    expect(result).toMatchObject({ songsRepicked: 2, calls: 2, budgetReached: false })
  })

  it('stops at a rate limit without touching the backlog', async () => {
    artists = [artist('Backlog', true)]
    matched = [approved('One', true), approved('Two', true)]
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(getPopularTracks).toHaveBeenCalledTimes(1)
    expect(matchArtist).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(result.rateLimited).toBe(true)
  })

  it('stops starting artists once the call budget is used', async () => {
    artists = [artist('Backlog', true)]
    matched = [approved('One', true), approved('Two', true), approved('Three', true)]
    const result = await matchPendingArtists(10, 2)
    expect(repicked()).toEqual(['One', 'Two'])
    expect(matchArtist).not.toHaveBeenCalled()
    expect(result).toMatchObject({ songsRepicked: 2, calls: 2, budgetReached: true })
  })
})

describe('the weekly song refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
    matched = [approved('One', true), approved('Two', true), approved('Three', true)]
  })

  it('skips artists whose songs need the refused releases lookup, and carries on', async () => {
    getPopularTracks
      .mockRejectedValueOnce(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'One', uri: 'own-song', durationMs: 1 }]))
      .mockImplementation(async () => [{ uri: 'own-song' }])
    const result = await refreshPopularTracks(30, 10)
    expect(result).toMatchObject({ updated: 2, waiting: 1, errors: 0, rateLimited: false })
    // A full set of songs is not replaced by a partial one; the attempt is dated so the artist goes to the back
    const first = update.mock.calls[0]![0]
    expect(first.where.id).toBe('One')
    expect(first.data).not.toHaveProperty('spotifyPopularTracks')
    expect(first.data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
  })

  it('stops at a rate limit', async () => {
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await refreshPopularTracks(30, 100)
    expect(getPopularTracks).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ updated: 0, rateLimited: true })
  })

  it('stops once the call budget is used', async () => {
    const result = await refreshPopularTracks(30, 100, 2)
    expect(result.updated).toBe(2)
  })

  it('notes a failed attempt without touching the songs', async () => {
    getPopularTracks.mockRejectedValueOnce(new Error('404'))
    await refreshPopularTracks(30, 1)
    const { data } = update.mock.calls[0]![0]
    expect(data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
    expect(data).not.toHaveProperty('spotifyPopularTracks')
  })

  it('records that refreshed songs were chosen by artist ID', async () => {
    await refreshPopularTracks(30, 1)
    expect(update.mock.calls[0]![0].data.spotifyTracksById).toBe(true)
  })
})

