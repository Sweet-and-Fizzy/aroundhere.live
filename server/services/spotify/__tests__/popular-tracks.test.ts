import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../../utils/prisma', () => ({ prisma: {} }))
vi.stubEnv('SPOTIFY_CLIENT_ID', 'id')
vi.stubEnv('SPOTIFY_CLIENT_SECRET', 'secret')
const { spotifyService } = await import('../index')

const KATIE = 'katie-clarinet'
const NARRATOR = 'katie-narrator'
const track = (name: string, artistId: string, artistName = 'Katie Porter') => ({
  id: name,
  name,
  uri: `spotify:track:${name}`,
  duration_ms: 1000,
  artists: [{ id: artistId, name: artistName }],
})

interface Catalogue {
  search: ReturnType<typeof track>[]
  albums?: Record<string, ReturnType<typeof track>[]>
}

/** Answers Spotify's token, track search, artist albums and albums-by-id requests */
function spotifyHas({ search, albums = {} }: Catalogue) {
  const requests: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = decodeURIComponent(input)
    if (url.includes('/api/token')) return Response.json({ access_token: 't', expires_in: 3600 })
    requests.push(url)
    if (url.includes('/search?')) return Response.json({ tracks: { items: search } })
    if (url.includes(`/artists/${KATIE}/albums`)) {
      return Response.json({ items: Object.keys(albums).map(id => ({ id })) })
    }
    if (url.includes('/albums?ids=')) {
      const ids = url.split('ids=')[1]!.split('&')[0]!.split(',')
      return Response.json({ albums: ids.map(id => ({ id, tracks: { items: albums[id] } })) })
    }
    return new Response('not found', { status: 404 })
  }))
  return requests
}

describe('picking an artist’s songs', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('leaves out songs by another artist with the same name', async () => {
    spotifyHas({
      search: [track('Chapter 104', NARRATOR), track('Chapter 38', NARRATOR), track('Timebending', KATIE)],
      albums: { chorochronos: [track('Chorochronos I', KATIE), track('Chorochronos II', KATIE)] },
    })
    const tracks = await spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter')
    expect(tracks.map(t => t.name)).toEqual(['Timebending', 'Chorochronos I', 'Chorochronos II'])
  })

  it('fills from the artist’s own releases when the search finds too few', async () => {
    spotifyHas({
      search: [track('Chapter 104', NARRATOR)],
      albums: {
        newest: [track('One', KATIE), track('Guest spot', 'someone-else', 'Someone Else'), track('Two', KATIE)],
        older: [track('One', KATIE), track('Three', KATIE), track('Four', KATIE), track('Five', KATIE)],
      },
    })
    const tracks = await spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter')
    expect(tracks.map(t => t.name)).toEqual(['One', 'Two', 'Three', 'Four'])
  })

  it('does not look up releases when the search already has enough', async () => {
    const requests = spotifyHas({
      search: ['A', 'B', 'C', 'D', 'E'].map(name => track(name, KATIE)),
    })
    const tracks = await spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter')
    expect(tracks.map(t => t.name)).toEqual(['A', 'B', 'C', 'D'])
    expect(requests).toHaveLength(1)
  })

  it('gives no songs to an artist with none of their own', async () => {
    spotifyHas({ search: [track('Chapter 104', NARRATOR)] })
    expect(await spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter')).toEqual([])
  })

  it('counts each request it makes', async () => {
    spotifyHas({
      search: [track('Timebending', KATIE)],
      albums: { chorochronos: [track('Chorochronos I', KATIE)] },
    })
    const before = spotifyService.callCount
    await spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter')
    expect(spotifyService.callCount - before).toBe(3)
  })
})
