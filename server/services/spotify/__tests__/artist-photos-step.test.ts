import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SpotifyEndpointUnavailableError, SpotifyRateLimitError } from '../types'

interface Row { id: string; spotifyId: string }
let rows: Row[] = []
const updateMany = vi.fn(async (_args: { where: Record<string, unknown>; data: Record<string, unknown> }) => ({ count: 1 }))
const findMany = vi.fn(async (args: { take: number }) => rows.slice(0, args.take))
vi.mock('../../../utils/prisma', () => ({
  prisma: { artist: { findMany, updateMany, fields: { spotifyId: 'spotifyId-field' } } },
}))

const getSeveralArtists = vi.fn()
const getArtistById = vi.fn()
let configured = true
vi.mock('../index', () => ({
  spotifyService: {
    getSeveralArtists: (ids: string[]) => getSeveralArtists(ids),
    getArtistById: (id: string, meter?: string) => getArtistById(id, meter),
    isConfigured: () => configured,
  },
}))

const { refreshArtistPhotos, photoStepFailed, PHOTO_CALL_BUDGET, PHOTO_REFRESH_DAYS } = await import('../artist-photos-step')

const artistsFor = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, spotifyId: `s${i}` }))
const withPhoto = (id: string) => ({ id, name: id, images: [{ url: `photo-${id}`, width: 640, height: 640 }] })
const saved = () => updateMany.mock.calls.map(([args]) => args)

describe('the nightly photo step', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    configured = true
    getSeveralArtists.mockImplementation(async (ids: string[]) => ids.map(withPhoto))
    getArtistById.mockImplementation(async (id: string) => withPhoto(id))
  })

  it('has a small budget and a monthly refresh', () => {
    expect(PHOTO_CALL_BUDGET).toBe(100)
    expect(PHOTO_REFRESH_DAYS).toBe(30)
  })

  it('fetches photos 50 at a time and saves each', async () => {
    rows = artistsFor(120)
    const result = await refreshArtistPhotos({ maxCalls: 100 })
    expect(getSeveralArtists).toHaveBeenCalledTimes(3)
    expect(getSeveralArtists.mock.calls[0]![0]).toHaveLength(50)
    expect(result).toMatchObject({ calls: 3, saved: 120, batched: true, stoppedForQuota: null })
    expect(saved()[0]!.data).toMatchObject({ spotifyPhotoUrl: 'photo-s0', spotifyPhotoFor: 's0' })
    expect(saved()[0]!.data.spotifyPhotoFetchedAt).toBeInstanceOf(Date)
  })

  it('falls back to single lookups when the batch lookup is refused', async () => {
    rows = artistsFor(3)
    getSeveralArtists.mockRejectedValue(new SpotifyEndpointUnavailableError('refused'))
    const result = await refreshArtistPhotos({ maxCalls: 10 })
    expect(getArtistById).toHaveBeenCalledTimes(3)
    expect(result).toMatchObject({ calls: 4, saved: 3, batched: false })
  })

  it('stays within the call budget on single lookups', async () => {
    rows = artistsFor(5)
    getSeveralArtists.mockRejectedValue(new SpotifyEndpointUnavailableError('refused'))
    const result = await refreshArtistPhotos({ maxCalls: 3 })
    expect(result.calls).toBe(3)
    expect(getArtistById).toHaveBeenCalledTimes(2)
  })

  it('stops for the night on a rate limit and keeps what it saved', async () => {
    rows = artistsFor(120)
    getSeveralArtists
      .mockImplementationOnce(async (ids: string[]) => ids.map(withPhoto))
      .mockRejectedValueOnce(new SpotifyRateLimitError('Retry-After 67000s: QUOTA_EXCEEDED'))
    const result = await refreshArtistPhotos({ maxCalls: 100 })
    expect(result.saved).toBe(50)
    expect(result.stoppedForQuota).toContain('QUOTA_EXCEEDED')
    expect(getSeveralArtists).toHaveBeenCalledTimes(2)
  })

  it('stops on a rate limit during single lookups too', async () => {
    rows = artistsFor(3)
    getSeveralArtists.mockRejectedValue(new SpotifyEndpointUnavailableError('refused'))
    getArtistById.mockRejectedValueOnce(new SpotifyRateLimitError('Retry-After 5s'))
    const result = await refreshArtistPhotos({ maxCalls: 10 })
    expect(result.stoppedForQuota).toContain('Retry-After')
    expect(getArtistById).toHaveBeenCalledTimes(1)
  })

  it('marks an artist with no images as looked up', async () => {
    rows = artistsFor(1)
    getSeveralArtists.mockResolvedValue([{ id: 's0', name: 's0', images: [] }])
    const result = await refreshArtistPhotos()
    expect(saved()[0]!.data).toMatchObject({ spotifyPhotoUrl: null, spotifyPhotoFor: 's0' })
    expect(saved()[0]!.data.spotifyPhotoFetchedAt).toBeInstanceOf(Date)
    expect(result).toMatchObject({ noPhoto: 1, saved: 0 })
  })

  it('treats an artist Spotify no longer knows as looked up with no photo, so it waits for the refresh, and counts it', async () => {
    rows = artistsFor(1)
    getSeveralArtists.mockResolvedValue([null])
    const result = await refreshArtistPhotos()
    expect(result.errors).toBe(1)
    expect(saved()[0]!.data).toEqual({ spotifyPhotoUrl: null, spotifyPhotoFor: 's0', spotifyPhotoFetchedAt: expect.any(Date) })
  })

  it('uses the photo meter for single lookups, not the matcher’s', async () => {
    rows = artistsFor(1)
    getSeveralArtists.mockRejectedValue(new SpotifyEndpointUnavailableError('refused'))
    await refreshArtistPhotos()
    expect(getArtistById).toHaveBeenCalledWith('s0', 'photos')
  })

  it('fails when Spotify is not set up', async () => {
    configured = false
    await expect(refreshArtistPhotos()).rejects.toThrow(/not configured/)
  })

  it('does not overwrite a match that changed meanwhile', async () => {
    rows = artistsFor(1)
    await refreshArtistPhotos()
    expect(saved()[0]!.where).toEqual({ id: 'a0', spotifyId: 's0' })
  })

  it('counts other failures and goes on', async () => {
    rows = artistsFor(60)
    getSeveralArtists
      .mockRejectedValueOnce(new Error('Spotify 500'))
      .mockImplementationOnce(async (ids: string[]) => ids.map(withPhoto))
    const result = await refreshArtistPhotos({ maxCalls: 10 })
    expect(result).toMatchObject({ errors: 50, saved: 10, calls: 2 })
  })

  it('asks only for approved matches whose photo is missing, belongs to another artist or is old, oldest first', async () => {
    rows = []
    const now = new Date('2027-01-31T00:00:00Z')
    await refreshArtistPhotos({ now })
    const where = (findMany.mock.calls[0]![0] as unknown as { where: Record<string, unknown>; orderBy: unknown }).where
    expect(where).toMatchObject({ spotifyId: { not: null }, spotifyMatchStatus: { in: ['AUTO_MATCHED', 'VERIFIED'] } })
    expect(where.OR).toEqual([
      { spotifyPhotoFetchedAt: null },
      { spotifyPhotoFor: null },
      { NOT: { spotifyPhotoFor: { equals: 'spotifyId-field' } } },
      { spotifyPhotoFetchedAt: { lt: new Date('2027-01-01T00:00:00Z') } },
    ])
    expect((findMany.mock.calls[0]![0] as unknown as { orderBy: unknown }).orderBy).toEqual({ spotifyPhotoFetchedAt: { sort: 'asc', nulls: 'first' } })
  })
})

describe('when the photo step counts as failed', () => {
  const run = (over = {}) => ({ calls: 2, saved: 0, noPhoto: 0, errors: 0, batched: true, stoppedForQuota: null, ...over })

  it('fails when every lookup failed', () => {
    expect(photoStepFailed(run({ errors: 100 }))).toBe(true)
  })

  it('does not fail when something was looked up, nothing was due, or Spotify asked us to wait', () => {
    expect(photoStepFailed(run({ errors: 3, saved: 1 }))).toBe(false)
    expect(photoStepFailed(run({ errors: 3, noPhoto: 1 }))).toBe(false)
    expect(photoStepFailed(run({ calls: 0 }))).toBe(false)
    expect(photoStepFailed(run({ errors: 50, stoppedForQuota: 'Retry-After 60s' }))).toBe(false)
  })
})
