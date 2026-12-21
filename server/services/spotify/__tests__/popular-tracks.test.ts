import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

vi.mock('../../../utils/prisma', () => ({ prisma: {} }))
vi.stubEnv('SPOTIFY_CLIENT_ID', 'id')
vi.stubEnv('SPOTIFY_CLIENT_SECRET', 'secret')
const { spotifyService } = await import('../index')
const { SpotifyReleasesUnavailableError } = await import('../types')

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

  describe('when Spotify refuses the releases lookup', () => {
    /** Track search works; the artist's releases are refused for `retryAfter` seconds */
    function releasesRefused(search: ReturnType<typeof track>[], retryAfter: string | null = '3600') {
      const requests: string[] = []
      vi.stubGlobal('fetch', vi.fn(async (input: string) => {
        const url = decodeURIComponent(input)
        if (url.includes('/api/token')) return Response.json({ access_token: 't', expires_in: 3600 })
        requests.push(url)
        if (url.includes('/search?')) return Response.json({ tracks: { items: search } })
        return new Response('{"error":{"status":429,"reason":"QUOTA_EXCEEDED"}}', {
          status: 429,
          headers: retryAfter ? { 'Retry-After': retryAfter } : {},
        })
      }))
      return requests
    }
    const attempt = () => spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter').then(() => null, (e: unknown) => e)

    // The service remembers a refusal. Each test runs on its own day, all in the
    // past, so no refusal reaches the next test or the ones outside this block.
    let day = Date.now() - 30 * 86_400_000
    beforeEach(() => {
      day += 2 * 86_400_000
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(day)
    })
    afterEach(() => vi.useRealTimers())

    it('says the songs are incomplete and hands back the ones it found', async () => {
      releasesRefused([track('Timebending', KATIE), track('Chapter 104', NARRATOR)])
      const error = await attempt()
      expect(error).toBeInstanceOf(SpotifyReleasesUnavailableError)
      expect((error as InstanceType<typeof SpotifyReleasesUnavailableError>).partial.map(t => t.name)).toEqual(['Timebending'])
    })

    it('does not ask for releases again until the refusal has passed', async () => {
      const requests = releasesRefused([track('Timebending', KATIE)], '3600')
      await attempt()
      expect(requests.filter(r => r.includes('/albums'))).toHaveLength(1)

      vi.setSystemTime(Date.now() + 30 * 60_000)
      expect(await attempt()).toBeInstanceOf(SpotifyReleasesUnavailableError)
      expect(requests.filter(r => r.includes('/albums'))).toHaveLength(1)

      vi.setSystemTime(Date.now() + 31 * 60_000)
      await attempt()
      expect(requests.filter(r => r.includes('/albums'))).toHaveLength(2)
    })

    it('still answers from the search alone when that finds enough', async () => {
      releasesRefused([track('Timebending', KATIE)])
      await attempt()
      releasesRefused(['A', 'B', 'C', 'D'].map(name => track(name, KATIE)))
      expect(await spotifyService.getPopularTracks(KATIE, 4, 'Katie Porter')).toHaveLength(4)
    })

    it('checks again after twelve hours however long Spotify says, so a day-long wait cannot swallow the next night', async () => {
      const requests = releasesRefused([track('Timebending', KATIE)], String(24 * 3600 + 120))
      await attempt()
      vi.setSystemTime(Date.now() + 11 * 3_600_000)
      await attempt()
      expect(requests.filter(r => r.includes('/albums'))).toHaveLength(1)
      vi.setSystemTime(Date.now() + 2 * 3_600_000)
      await attempt()
      expect(requests.filter(r => r.includes('/albums'))).toHaveLength(2)
    })

    it('treats a refusal of the second releases request the same way', async () => {
      vi.stubGlobal('fetch', vi.fn(async (input: string) => {
        const url = decodeURIComponent(input)
        if (url.includes('/api/token')) return Response.json({ access_token: 't', expires_in: 3600 })
        if (url.includes('/search?')) return Response.json({ tracks: { items: [track('Timebending', KATIE)] } })
        if (url.includes(`/artists/${KATIE}/albums`)) return Response.json({ items: [{ id: 'a1' }] })
        return new Response('refused', { status: 429, headers: { 'Retry-After': '600' } })
      }))
      const error = await attempt()
      expect(error).toBeInstanceOf(SpotifyReleasesUnavailableError)
      expect((error as InstanceType<typeof SpotifyReleasesUnavailableError>).partial).toHaveLength(1)
    })

    it('waits an hour when Spotify does not say how long', async () => {
      const requests = releasesRefused([track('Timebending', KATIE)], null)
      await attempt()
      vi.setSystemTime(Date.now() + 59 * 60_000)
      await attempt()
      expect(requests.filter(r => r.includes('/albums'))).toHaveLength(1)
    })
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
