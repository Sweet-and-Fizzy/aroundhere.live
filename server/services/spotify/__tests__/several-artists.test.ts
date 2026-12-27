import { describe, it, expect, vi, afterEach } from 'vitest'
import { SpotifyEndpointUnavailableError, SpotifyRateLimitError } from '../types'

vi.mock('../../../utils/prisma', () => ({ prisma: {} }))
vi.stubEnv('SPOTIFY_CLIENT_ID', 'id')
vi.stubEnv('SPOTIFY_CLIENT_SECRET', 'secret')
const { spotifyService } = await import('../index')

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => {
  const fetch = vi.fn(async (url: string) =>
    url.includes('/api/token')
      ? Response.json({ access_token: 't', expires_in: 3600 })
      : new Response(JSON.stringify(body), { status, headers })
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('looking up several artists at once', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the ids in one call and returns each artist or null in order', async () => {
    const fetch = answer(200, { artists: [{ id: 'a', name: 'A', images: [{ url: 'u', width: 640, height: 640 }] }, null] })
    const found = await spotifyService.getSeveralArtists(['a', 'b'])
    expect(found.map(a => a?.id ?? null)).toEqual(['a', null])
    expect(found[0]!.images[0]!.url).toBe('u')
    expect(String(fetch.mock.calls.at(-1)![0])).toContain('/artists?ids=a,b')
  })

  it('refuses more than 50 ids', async () => {
    await expect(spotifyService.getSeveralArtists(Array.from({ length: 51 }, (_, i) => `x${i}`))).rejects.toThrow()
  })

  it('reports the lookup as unavailable when Spotify refuses it', async () => {
    answer(403, { error: { status: 403 } })
    await expect(spotifyService.getSeveralArtists(['a'])).rejects.toBeInstanceOf(SpotifyEndpointUnavailableError)
    answer(404, { error: { status: 404 } })
    await expect(spotifyService.getSeveralArtists(['a'])).rejects.toBeInstanceOf(SpotifyEndpointUnavailableError)
  })

  it('reports a rate limit with how long to wait', async () => {
    answer(429, { error: { reason: 'QUOTA_EXCEEDED' } }, { 'Retry-After': '67000' })
    const err = await spotifyService.getSeveralArtists(['a']).catch(e => e)
    expect(err).toBeInstanceOf(SpotifyRateLimitError)
    expect(err.message).toContain('67000')
    expect(err.message).toContain('QUOTA_EXCEEDED')
  })
  it('reports a rate limit on the single lookup too', async () => {
    answer(429, { error: { reason: 'QUOTA_EXCEEDED' } }, { 'Retry-After': '30' })
    await expect(spotifyService.getArtistById('a')).rejects.toBeInstanceOf(SpotifyRateLimitError)
  })

  it('keeps photo lookups off the count the matcher budgets by', async () => {
    answer(200, { artists: [{ id: 'a', name: 'A', images: [] }], id: 'a', name: 'A', images: [] })
    const before = spotifyService.callCount
    await spotifyService.getSeveralArtists(['a'])
    await spotifyService.getArtistById('a', 'photos')
    expect(spotifyService.callCount).toBe(before)
    await spotifyService.getArtistById('a')
    expect(spotifyService.callCount).toBe(before + 1)
  })
})
