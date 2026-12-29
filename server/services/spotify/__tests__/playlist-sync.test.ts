import { describe, it, expect, vi } from 'vitest'
import { SpotifyRateLimitError, SpotifyReleasesUnavailableError } from '../types'

const show = (id: string, isCancelled: boolean) => ({
  id,
  title: id,
  isCancelled,
  startsAt: new Date(Date.now() + 86_400_000),
  eventArtists: [{
    artist: {
      id: `artist-${id}`,
      name: id,
      spotifyId: id,
      spotifyName: id,
      spotifyMatchStatus: 'AUTO_MATCHED',
      spotifyPopularTracks: [{ uri: `track-${id}` }],
    },
  }],
})
let shows = [show('on', false), show('off', true)]
let playlistRegion: string | null = null
let asked: object = {}
const replacePlaylistTracks = vi.fn()
const artistUpdate = vi.fn<(args: unknown) => Promise<unknown>>(async () => ({}))
const getPopularTracks = vi.fn(async () => [{ uri: 'fetched' }])
const withSongs = (id: string, spotifyPopularTracks: unknown[], spotifyTracksUpdatedAt: Date | null) => {
  const s = show(id, false)
  Object.assign(s.eventArtists[0]!.artist, { spotifyPopularTracks, spotifyTracksUpdatedAt })
  return s
}

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    spotifyPlaylist: {
      findUnique: async () => ({ playlistId: 'p', name: 'P', syncEnabled: true, daysAhead: 30, regionId: playlistRegion }),
      update: async () => ({}),
    },
    event: {
      findMany: async ({ where }: { where: { isCancelled?: boolean } }) => {
        asked = where
        return shows.filter(s => where.isCancelled === undefined || s.isCancelled === where.isCancelled)
      },
    },
    spotifyPlaylistTrack: { findMany: async () => [], createMany: async () => ({}) },
    artist: { update: (args: unknown) => artistUpdate(args) },
  },
}))
vi.mock('../index', () => ({
  spotifyService: { addTracksToPlaylist: vi.fn(), replacePlaylistTracks, getPopularTracks },
}))
vi.mock('../../notifications', () => ({ sendSlackNotification: vi.fn() }))

const { syncPlaylist } = await import('../playlist-sync')

describe('syncing a playlist', () => {
  it('leaves out artists whose show is cancelled', async () => {
    await syncPlaylist('p')
    expect(replacePlaylistTracks).toHaveBeenCalledWith('p', ['track-on'])
  })

  it('keeps the areas due a playlist of their own out of the main one', async () => {
    await syncPlaylist('p')
    expect(asked).toMatchObject({
      region: { isPublic: true, slug: { notIn: ['boston', 'cambridge-and-somerville', 'manhattan', 'brooklyn'] } },
    })

    playlistRegion = 'boston-id'
    await syncPlaylist('p')
    expect(asked).toMatchObject({ regionId: 'boston-id' })
    expect(asked).not.toHaveProperty('region')
    playlistRegion = null
  })

  it('does not look again for songs when an artist was checked and has none', async () => {
    shows = [withSongs('none', [], new Date('2026-12-01'))]
    getPopularTracks.mockClear()
    await syncPlaylist('p')
    expect(getPopularTracks).not.toHaveBeenCalled()
  })

  it('stops fetching songs once Spotify refuses for the day', async () => {
    shows = [withSongs('first', [], null), withSongs('second', [], null)]
    getPopularTracks.mockClear()
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    await syncPlaylist('p')
    expect(getPopularTracks).toHaveBeenCalledTimes(1)
    getPopularTracks.mockImplementation(async () => [{ uri: 'fetched' }])
  })

  it('keeps fetching for other artists when only the releases lookup is refused', async () => {
    shows = [withSongs('first', [], null), withSongs('second', [], null)]
    getPopularTracks.mockClear()
    replacePlaylistTracks.mockClear()
    getPopularTracks
      .mockRejectedValueOnce(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'One', uri: 'partial', durationMs: 1 }]))
      .mockImplementationOnce(async () => [{ uri: 'fetched' }])
    artistUpdate.mockClear()
    await syncPlaylist('p')
    expect(getPopularTracks).toHaveBeenCalledTimes(2)
    // Saved as incomplete, so the nightly re-pick fills in the rest
    expect(artistUpdate.mock.calls[0]![0]).toMatchObject({
      where: { id: 'artist-first' },
      data: { spotifyPopularTracks: [{ uri: 'partial' }], spotifyTracksById: false },
    })
    // The songs found so far go in the playlist
    expect(replacePlaylistTracks).toHaveBeenCalledWith('p', ['partial', 'fetched'])
    getPopularTracks.mockImplementation(async () => [{ uri: 'fetched' }])
  })

  it('fetches songs for an artist never checked', async () => {
    shows = [withSongs('new', [], null)]
    replacePlaylistTracks.mockClear()
    await syncPlaylist('p')
    expect(replacePlaylistTracks).toHaveBeenCalledWith('p', ['fetched'])
  })
})
