import { describe, it, expect, vi, afterEach } from 'vitest'
import { SpotifyRateLimitError } from '../types'

vi.mock('../../../utils/prisma', () => ({ prisma: {} }))
vi.stubEnv('SPOTIFY_CLIENT_ID', 'id')
vi.stubEnv('SPOTIFY_CLIENT_SECRET', 'secret')
const { spotifyService } = await import('../index')

const answerWith = (status: number) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url.includes('/api/token')
      ? Response.json({ access_token: 't', expires_in: 3600 })
      : new Response('{"error":{"reason":"QUOTA_EXCEEDED"}}', { status })
  ))

describe('Spotify rate limits', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('tells a rate limit apart from other failures', async () => {
    answerWith(429)
    await expect(spotifyService.searchArtist('Zyn')).rejects.toBeInstanceOf(SpotifyRateLimitError)
    await expect(spotifyService.getPopularTracks('1', 4, 'Zyn')).rejects.toBeInstanceOf(SpotifyRateLimitError)
    answerWith(500)
    await expect(spotifyService.searchArtist('Zyn')).rejects.not.toBeInstanceOf(SpotifyRateLimitError)
  })
})
