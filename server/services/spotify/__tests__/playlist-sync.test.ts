import { describe, it, expect, vi } from 'vitest'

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
const shows = [show('on', false), show('off', true)]
const replacePlaylistTracks = vi.fn()

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    spotifyPlaylist: {
      findUnique: async () => ({ playlistId: 'p', name: 'P', syncEnabled: true, daysAhead: 30 }),
      update: async () => ({}),
    },
    event: {
      findMany: async ({ where }: { where: { isCancelled?: boolean } }) =>
        shows.filter(s => where.isCancelled === undefined || s.isCancelled === where.isCancelled),
    },
    spotifyPlaylistTrack: { findMany: async () => [], createMany: async () => ({}) },
  },
}))
vi.mock('../index', () => ({ spotifyService: { addTracksToPlaylist: vi.fn(), replacePlaylistTracks } }))
vi.mock('../../notifications', () => ({ sendSlackNotification: vi.fn() }))

const { syncPlaylist } = await import('../playlist-sync')

describe('syncing a playlist', () => {
  it('leaves out artists whose show is cancelled', async () => {
    await syncPlaylist('p')
    expect(replacePlaylistTracks).toHaveBeenCalledWith('p', ['track-on'])
  })
})
