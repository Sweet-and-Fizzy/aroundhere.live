// The nightly step that keeps artists' Spotify photos. It fills in matched
// artists with no photo for their current match first, then refreshes the
// oldest, within its own small budget so it never takes calls the matcher
// needs. The page only ever reads what this stores.
import { prisma } from '../../utils/prisma'
import { spotifyService } from './index'
import { pickArtistPhoto } from './artist-photo'
import { SpotifyEndpointUnavailableError, SpotifyRateLimitError, type SpotifyArtist } from './types'

export const PHOTO_CALL_BUDGET = 100
export const PHOTO_REFRESH_DAYS = 30
const BATCH = 50
const PAUSE_MS = 100

export interface PhotoStepResult {
  calls: number
  saved: number
  noPhoto: number
  errors: number
  /** Whether the run could use the 50-at-a-time lookup */
  batched: boolean
  /** Spotify's answer when a rate limit stopped the run for the night */
  stoppedForQuota: string | null
}

interface Due { id: string; spotifyId: string }

/**
 * A run that made calls and got nothing back has failed, so the cron monitor
 * hears of it. A rate limit is Spotify asking us to wait, not a failure.
 */
export function photoStepFailed(result: PhotoStepResult): boolean {
  return result.calls > 0 && result.saved + result.noPhoto === 0 && result.errors > 0 && !result.stoppedForQuota
}

export async function refreshArtistPhotos(opts: { maxCalls?: number; refreshDays?: number; now?: Date } = {}): Promise<PhotoStepResult> {
  const maxCalls = opts.maxCalls ?? PHOTO_CALL_BUDGET
  const now = opts.now ?? new Date()
  const staleBefore = new Date(now.getTime() - (opts.refreshDays ?? PHOTO_REFRESH_DAYS) * 86_400_000)
  if (!spotifyService.isConfigured()) throw new Error('Spotify is not configured')
  const result: PhotoStepResult = { calls: 0, saved: 0, noPhoto: 0, errors: 0, batched: true, stoppedForQuota: null }

  const due = await prisma.artist.findMany({
    where: {
      spotifyId: { not: null },
      spotifyMatchStatus: { in: ['AUTO_MATCHED', 'VERIFIED'] },
      OR: [
        { spotifyPhotoFetchedAt: null },
        { spotifyPhotoFor: null },
        // Column against column; Prisma takes a field reference only inside equals
        { NOT: { spotifyPhotoFor: { equals: prisma.artist.fields.spotifyId } } },
        { spotifyPhotoFetchedAt: { lt: staleBefore } },
      ],
    },
    orderBy: { spotifyPhotoFetchedAt: { sort: 'asc', nulls: 'first' } },
    select: { id: true, spotifyId: true },
    take: maxCalls * BATCH,
  }) as Due[]

  // Written only while the artist still has the match that was asked about
  const save = async (artist: Due, found: SpotifyArtist | null) => {
    const where = { id: artist.id, spotifyId: artist.spotifyId }
    if (!found) {
      // Spotify no longer knows the id: no photo until the refresh asks again; a person sees the count
      result.errors++
      await prisma.artist.updateMany({ where, data: { spotifyPhotoUrl: null, spotifyPhotoFor: artist.spotifyId, spotifyPhotoFetchedAt: now } })
      return
    }
    const url = pickArtistPhoto(found.images)
    await prisma.artist.updateMany({ where, data: { spotifyPhotoUrl: url, spotifyPhotoFor: artist.spotifyId, spotifyPhotoFetchedAt: now } })
    if (url) result.saved++
    else result.noPhoto++
  }

  let next = 0
  while (next < due.length && result.calls < maxCalls) {
    const group = result.batched ? due.slice(next, next + BATCH) : [due[next]!]
    try {
      result.calls++
      const found = result.batched
        ? await spotifyService.getSeveralArtists(group.map(a => a.spotifyId))
        : [await spotifyService.getArtistById(group[0]!.spotifyId, 'photos')]
      for (const [i, artist] of group.entries()) await save(artist, found[i] ?? null)
      next += group.length
    } catch (err) {
      if (err instanceof SpotifyRateLimitError) {
        result.stoppedForQuota = err.message
        console.warn(`[Photos] Spotify rate limit, stopping for the night: ${err.message}`)
        break
      }
      if (err instanceof SpotifyEndpointUnavailableError && result.batched) {
        // Try the same artists again one at a time
        result.batched = false
        continue
      }
      console.error('[Photos] Lookup failed:', err)
      result.errors += group.length
      next += group.length
    }
    await new Promise(resolve => setTimeout(resolve, PAUSE_MS))
  }
  return result
}
