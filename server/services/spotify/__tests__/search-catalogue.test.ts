import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../../utils/prisma', () => ({ prisma: {} }))
vi.stubEnv('SPOTIFY_CLIENT_ID', 'id')
vi.stubEnv('SPOTIFY_CLIENT_SECRET', 'secret')
const { spotifyService } = await import('../index')
const { SpotifyRateLimitError } = await import('../types')

function spotifyAnswers(body: unknown, status = 200) {
  const requests: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = decodeURIComponent(input).replace(/\+/g, ' ')
    if (url.includes('/api/token')) return Response.json({ access_token: 't', expires_in: 3600 })
    requests.push(url)
    return Response.json(body, { status })
  }))
  return requests
}

const album = { name: 'Conversation No. 1', album_type: 'album', release_date: '2025-08-22', artists: [{ id: 'clarinet', name: 'Katie Porter' }] }
const song = {
  name: 'Chapter 35',
  artists: [{ id: 'narrator', name: 'Katie Porter' }, { id: 'guest', name: 'Pippa Jayne' }],
  album: { name: 'Bind', album_type: 'album', release_date: '2015-05-01' },
}

describe('searching Spotify’s catalogue by artist name', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for albums and songs together in one request', async () => {
    const requests = spotifyAnswers({ albums: { items: [] }, tracks: { items: [] } })
    await spotifyService.searchCatalogue('Katie Porter', 0)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toContain('q=artist:"Katie Porter"')
    expect(requests[0]).toContain('type=album,track')
    expect(requests[0]).toContain('offset=0')
  })

  it('asks for the second page by offset', async () => {
    const requests = spotifyAnswers({ albums: { items: [] }, tracks: { items: [] } })
    await spotifyService.searchCatalogue('Katie Porter', 1)
    expect(requests[0]).toContain('offset=10')
  })

  it('returns releases and songs with the IDs of the artists on them', async () => {
    spotifyAnswers({ albums: { items: [album] }, tracks: { items: [song] } })
    expect(await spotifyService.searchCatalogue('Katie Porter', 0)).toEqual([
      { artistIds: ['clarinet'], release: 'Conversation No. 1', year: '2025', type: 'album', song: null },
      { artistIds: ['narrator', 'guest'], release: 'Bind', year: '2015', type: 'album', song: 'Chapter 35' },
    ])
  })

  it('copes with a quote in the name and with missing parts of the answer', async () => {
    const requests = spotifyAnswers({ albums: { items: [null] } })
    expect(await spotifyService.searchCatalogue('The "Real" Band', 0)).toEqual([])
    expect(requests[0]).toContain('q=artist:"The Real Band"')
  })

  it('reports a refused search as a rate limit', async () => {
    spotifyAnswers({ error: {} }, 429)
    await expect(spotifyService.searchCatalogue('Katie Porter', 0)).rejects.toBeInstanceOf(SpotifyRateLimitError)
  })

  it('counts the request', async () => {
    spotifyAnswers({ albums: { items: [] }, tracks: { items: [] } })
    const before = spotifyService.callCount
    await spotifyService.searchCatalogue('Katie Porter', 0)
    expect(spotifyService.callCount).toBe(before + 1)
  })
})

describe('listing one artist’s releases', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns the names, years and kinds of the artist’s releases', async () => {
    const requests = spotifyAnswers({ items: [{ name: 'Horror Spectrum', album_type: 'album', release_date: '2019-03-01' }, null] })
    expect(await spotifyService.getArtistReleases('bunnies')).toEqual([{ name: 'Horror Spectrum', year: '2019', type: 'album' }])
    expect(requests[0]).toContain('/artists/bunnies/albums?include_groups=album,single&limit=10')
  })

  it('says the lookup is unavailable when Spotify refuses it, and leaves it alone afterwards', async () => {
    const { SpotifyReleasesUnavailableError } = await import('../types')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() - 90 * 86_400_000)
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input.includes('/api/token')) return Response.json({ access_token: 't', expires_in: 3600 })
      requests.push(input)
      return new Response('refused', { status: 429, headers: { 'Retry-After': '600' } })
    }))
    await expect(spotifyService.getArtistReleases('bunnies')).rejects.toBeInstanceOf(SpotifyReleasesUnavailableError)
    await expect(spotifyService.getArtistReleases('bunnies')).rejects.toBeInstanceOf(SpotifyReleasesUnavailableError)
    expect(requests).toHaveLength(1)
    vi.useRealTimers()
  })
})
