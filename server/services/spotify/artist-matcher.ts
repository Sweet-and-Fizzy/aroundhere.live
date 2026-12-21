/**
 * Artist Matcher Service
 *
 * Processes artists with PENDING Spotify status:
 * - Searches Spotify for matches
 * - Calculates confidence scores
 * - Updates status to AUTO_MATCHED, NEEDS_REVIEW, or NO_MATCH (tribute acts always go to review)
 * - Fetches popular tracks for matched artists
 */

import { prisma } from '../../utils/prisma'
import { spotifyService } from './index'
import { looksLikeTribute } from './tribute'
import { SpotifyRateLimitError, SpotifyReleasesUnavailableError, type PopularTrack } from './types'
import type { Prisma, SpotifyMatchStatus } from '@prisma/client'

// Confidence thresholds
const AUTO_MATCH_THRESHOLD = 0.9  // >= 0.9 = auto-matched
const REVIEW_THRESHOLD = 0.5      // 0.5-0.9 = needs review, < 0.5 = no match

// Rate limiting
const DELAY_BETWEEN_ARTISTS_MS = 500  // Avoid hitting Spotify rate limits
const REPICK_BATCH = 200

export interface MatchResult {
  artistId: string
  artistName: string
  status: SpotifyMatchStatus
  spotifyId?: string
  spotifyName?: string
  confidence?: number
  error?: string
  rateLimited?: boolean
  songsWaiting?: boolean // Matched, but the songs need the releases lookup Spotify is refusing
}

export interface MatchJobResult {
  processed: number
  autoMatched: number
  needsReview: number
  noMatch: number
  errors: number
  rateLimited: boolean  // Stopped early; the remaining artists stay pending for the next run
  songsRepicked: number // Approved artists whose songs were chosen again, by artist ID
  repickedEmpty: number // Of those, how many have no songs of their own, so drop out of the playlists
  songsWaiting: number  // Artists whose songs need the releases lookup, which Spotify is refusing for now
  calls: number         // Spotify requests this run made
  budgetReached: boolean
  results: MatchResult[]
}

// Spotify does not publish our daily quota. About 850 requests in a day used it up on 2026-12-15.
export const NIGHTLY_CALL_BUDGET = 200
const REFRESH_CALL_BUDGET = 300
const APPROVED: SpotifyMatchStatus[] = ['AUTO_MATCHED', 'VERIFIED']

/**
 * Pending artists with a music event. Comedians, authors and others who only
 * appear at non-music events are never looked up.
 */
function findPendingMusicians(take: number, event: Prisma.EventWhereInput, excludeIds: string[] = []) {
  return prisma.artist.findMany({
    where: {
      spotifyMatchStatus: 'PENDING',
      id: { notIn: excludeIds },
      eventArtists: { some: { event: { ...event, isMusic: true } } },
    },
    take,
    orderBy: { createdAt: 'asc' },
  })
}

/**
 * Approved artists whose stored songs were chosen by name, so may belong to
 * someone else with that name.
 */
function findSongsPickedByName(take: number, where: Prisma.ArtistWhereInput, excludeIds: string[] = []) {
  return prisma.artist.findMany({
    where: {
      spotifyTracksById: false,
      spotifyId: { not: null },
      spotifyMatchStatus: { in: APPROVED },
      id: { notIn: excludeIds },
      ...where,
    },
    take,
    // Longest since the last attempt first, so one that keeps failing does not hold up the rest
    orderBy: { spotifyTracksUpdatedAt: { sort: 'asc', nulls: 'first' } },
  })
}

/** Note a failed attempt at an artist's songs. The songs themselves are left as they were. */
function noteFailedSongAttempt(artistId: string) {
  return prisma.artist.update({ where: { id: artistId }, data: { spotifyTracksUpdatedAt: new Date() } })
}

/**
 * The nightly job: match new artists playing soon, choose songs again for
 * approved artists whose songs were picked by name, then work through the
 * backlog of pending artists. Stops starting artists once `maxCalls` Spotify
 * requests have been made.
 */
export async function matchPendingArtists(
  limit = 50,
  maxCalls = NIGHTLY_CALL_BUDGET
): Promise<MatchJobResult> {
  if (!spotifyService.isConfigured()) {
    throw new Error('Spotify API not configured')
  }

  const result: MatchJobResult = {
    processed: 0,
    autoMatched: 0,
    needsReview: 0,
    noMatch: 0,
    errors: 0,
    rateLimited: false,
    songsRepicked: 0,
    repickedEmpty: 0,
    songsWaiting: 0,
    calls: 0,
    budgetReached: false,
    results: [],
  }

  const callsAtStart = spotifyService.callCount
  /** Whether another artist may be started. Call it only with an artist waiting, since it records a stop. */
  const mayContinue = () => {
    result.calls = spotifyService.callCount - callsAtStart
    if (result.calls >= maxCalls) result.budgetReached = true
    return !result.rateLimited && !result.budgetReached
  }
  const stopped = () => result.rateLimited || result.budgetReached

  const match = async (pendingArtists: { id: string; name: string }[]) => {
    for (const artist of pendingArtists) {
      if (!mayContinue()) return
      const matchResult = await matchSingleArtist(artist.id, artist.name)
      result.results.push(matchResult)
      result.processed++

      switch (matchResult.status) {
        case 'AUTO_MATCHED':
          result.autoMatched++
          break
        case 'NEEDS_REVIEW':
          result.needsReview++
          break
        case 'NO_MATCH':
          result.noMatch++
          break
      }

      if (matchResult.error) {
        result.errors++
      }
      if (matchResult.songsWaiting) result.songsWaiting++

      // Every further request would be refused too
      if (matchResult.rateLimited) {
        result.rateLimited = true
      }

      await sleep(DELAY_BETWEEN_ARTISTS_MS)
    }
  }

  // Artists with upcoming shows first, since they feed the playlists
  const upcoming = await findPendingMusicians(limit, { startsAt: { gte: new Date() } })
  await match(upcoming)

  if (!stopped()) await repickSongs(result, mayContinue)

  if (!stopped() && upcoming.length < limit) {
    await match(await findPendingMusicians(limit - upcoming.length, {}, upcoming.map(a => a.id)))
  }

  result.calls = spotifyService.callCount - callsAtStart
  return result
}

/**
 * Choose songs again, by artist ID, for approved artists: those in a playlist
 * now, then the others playing soon. The match itself is not judged.
 */
async function repickSongs(result: MatchJobResult, mayContinue: () => boolean): Promise<void> {
  const inPlaylists = await findSongsPickedByName(REPICK_BATCH, { spotifyPlaylistTracks: { some: {} } })
  const playingSoon = await findSongsPickedByName(
    REPICK_BATCH,
    { eventArtists: { some: { event: { isMusic: true, isCancelled: false, startsAt: { gte: new Date() } } } } },
    inPlaylists.map(a => a.id)
  )

  for (const artist of [...inPlaylists, ...playingSoon]) {
    if (!mayContinue()) return
    try {
      const tracks = await spotifyService.getPopularTracks(artist.spotifyId!, 4, artist.spotifyName || artist.name)
      await prisma.artist.update({
        where: { id: artist.id },
        data: {
          spotifyPopularTracks: JSON.parse(JSON.stringify(tracks)),
          spotifyTracksUpdatedAt: new Date(),
          spotifyTracksById: true,
        },
      })
      result.songsRepicked++
      if (tracks.length === 0) result.repickedEmpty++
    } catch (err) {
      if (err instanceof SpotifyReleasesUnavailableError) {
        // Keep the songs found so far. The artist stays queued for the rest, and the attempt is
        // dated so it goes to the back and the artists behind it get their turn.
        result.songsWaiting++
        await prisma.artist.update({
          where: { id: artist.id },
          data: {
            spotifyTracksUpdatedAt: new Date(),
            ...(err.partial.length > 0
              ? { spotifyPopularTracks: JSON.parse(JSON.stringify(err.partial)), spotifyTracksById: false }
              : {}),
          },
        })
        await sleep(DELAY_BETWEEN_ARTISTS_MS)
        continue
      }
      // The stored songs stay until a later run succeeds
      console.error(`Failed to re-pick songs for ${artist.name}:`, err)
      result.errors++
      if (err instanceof SpotifyRateLimitError) result.rateLimited = true
      else await noteFailedSongAttempt(artist.id)
    }
    await sleep(DELAY_BETWEEN_ARTISTS_MS)
  }
}

/**
 * Match a single artist by ID
 */
export async function matchSingleArtist(
  artistId: string,
  artistName: string
): Promise<MatchResult> {
  try {
    const match = await spotifyService.matchArtist(artistName)

    if (!match) {
      // No match found
      await prisma.artist.update({
        where: { id: artistId },
        data: {
          spotifyMatchStatus: 'NO_MATCH',
          spotifyMatchConfidence: 0,
        },
      })

      return {
        artistId,
        artistName,
        status: 'NO_MATCH',
      }
    }

    // Determine status based on confidence
    let status: SpotifyMatchStatus
    if (match.confidence >= AUTO_MATCH_THRESHOLD) {
      status = (await isTributeAct(artistId)) ? 'NEEDS_REVIEW' : 'AUTO_MATCHED'
    } else if (match.confidence >= REVIEW_THRESHOLD) {
      status = 'NEEDS_REVIEW'
    } else {
      status = 'NO_MATCH'
    }

    // For auto-matched or needs-review, fetch popular tracks
    let popularTracks = null
    let partialTracks: PopularTrack[] = []
    let songsWaiting = false
    if (status === 'AUTO_MATCHED' || status === 'NEEDS_REVIEW') {
      try {
        popularTracks = await spotifyService.getPopularTracks(match.artist.id, 4, match.artist.name)
      } catch (err) {
        if (err instanceof SpotifyRateLimitError) throw err
        if (err instanceof SpotifyReleasesUnavailableError) {
          partialTracks = err.partial
          songsWaiting = true
        } else console.warn(`Failed to get tracks for ${artistName}:`, err)
      }
    }

    // Update artist record
    await prisma.artist.update({
      where: { id: artistId },
      data: {
        spotifyId: match.artist.id,
        spotifyName: match.artist.name,
        spotifyMatchConfidence: match.confidence,
        spotifyMatchStatus: status,
        // Without the full set of songs for this match, clear any left from an earlier one and
        // keep what was found. Not marked complete, so the sync or the nightly re-pick finishes it.
        spotifyPopularTracks: JSON.parse(JSON.stringify(popularTracks ?? partialTracks)),
        spotifyTracksUpdatedAt: popularTracks ? new Date() : null,
        spotifyTracksById: !!popularTracks,
      },
    })

    return {
      artistId,
      artistName,
      status,
      spotifyId: match.artist.id,
      spotifyName: match.artist.name,
      confidence: match.confidence,
      songsWaiting,
    }
  } catch (err) {
    console.error(`Error matching artist ${artistName}:`, err)

    return {
      artistId,
      artistName,
      status: 'PENDING',  // Keep pending on error to retry later
      error: err instanceof Error ? err.message : 'Unknown error',
      rateLimited: err instanceof SpotifyRateLimitError,
    }
  }
}

async function isTributeAct(artistId: string): Promise<boolean> {
  const events = await prisma.event.findMany({
    where: { isMusic: true, eventArtists: { some: { artistId } } },
    select: { title: true, description: true },
  })
  return events.some(looksLikeTribute)
}

/**
 * Manually set an artist's Spotify match
 */
export async function manuallyMatchArtist(
  artistId: string,
  spotifyId: string
): Promise<MatchResult> {
  const artist = await prisma.artist.findUnique({
    where: { id: artistId },
  })

  if (!artist) {
    throw new Error('Artist not found')
  }

  try {
    // Fetch artist info from Spotify using the artist ID
    const spotifyArtist = await spotifyService.getArtistById(spotifyId)

    if (!spotifyArtist) {
      throw new Error(`Invalid Spotify artist ID: ${spotifyId}`)
    }

    // Fetch popular tracks
    let popularTracks = null
    try {
      popularTracks = await spotifyService.getPopularTracks(spotifyId, 4, spotifyArtist.name)
    } catch (err) {
      console.warn(`Failed to get tracks for artist ${spotifyId}:`, err)
    }

    await prisma.artist.update({
      where: { id: artistId },
      data: {
        spotifyId,
        spotifyName: spotifyArtist.name,
        spotifyMatchConfidence: 1.0,  // Manual = 100% confidence
        spotifyMatchStatus: 'VERIFIED',
        // Without songs for this match, clear any left from an earlier one; the playlist sync fetches them
        spotifyPopularTracks: popularTracks ? JSON.parse(JSON.stringify(popularTracks)) : [],
        spotifyTracksUpdatedAt: popularTracks ? new Date() : null,
        spotifyTracksById: !!popularTracks,
      },
    })

    return {
      artistId,
      artistName: artist.name,
      status: 'VERIFIED',
      spotifyId,
      spotifyName: spotifyArtist.name,
      confidence: 1.0,
    }
  } catch (err) {
    throw new Error(
      `Failed to match artist: ${err instanceof Error ? err.message : 'Unknown error'}`
    )
  }
}

/**
 * Mark an artist as having no Spotify presence
 */
export async function markArtistNoMatch(artistId: string): Promise<void> {
  await prisma.artist.update({
    where: { id: artistId },
    data: {
      spotifyId: null,
      spotifyName: null,
      spotifyMatchConfidence: null,
      spotifyMatchStatus: 'NO_MATCH',
      spotifyPopularTracks: undefined,
      spotifyTracksUpdatedAt: null,
    },
  })
}

/**
 * Reset an artist to pending status (for re-matching)
 */
export async function resetArtistMatch(artistId: string): Promise<void> {
  await prisma.artist.update({
    where: { id: artistId },
    data: {
      spotifyId: null,
      spotifyName: null,
      spotifyMatchConfidence: null,
      spotifyMatchStatus: 'PENDING',
      spotifyPopularTracks: undefined,
      spotifyTracksUpdatedAt: null,
    },
  })
}

/**
 * Get statistics on artist matching status
 */
export async function getMatchingStats(): Promise<{
  pending: number
  autoMatched: number
  needsReview: number
  verified: number
  noMatch: number
  total: number
}> {
  const [pending, autoMatched, needsReview, verified, noMatch] =
    await Promise.all([
      prisma.artist.count({
        where: { spotifyMatchStatus: 'PENDING', eventArtists: { some: { event: { isMusic: true } } } },
      }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'AUTO_MATCHED' } }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'NEEDS_REVIEW' } }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'VERIFIED' } }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'NO_MATCH' } }),
    ])

  return {
    pending,
    autoMatched,
    needsReview,
    verified,
    noMatch,
    total: pending + autoMatched + needsReview + verified + noMatch,
  }
}

/**
 * Refresh songs for approved artists whose songs are old, missing, or were
 * chosen by name (run weekly)
 */
export async function refreshPopularTracks(
  olderThanDays = 30,
  limit = 100,
  maxCalls = REFRESH_CALL_BUDGET
): Promise<{ updated: number; waiting: number; errors: number; rateLimited: boolean }> {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - olderThanDays)

  const artists = await prisma.artist.findMany({
    where: {
      spotifyId: { not: null },
      spotifyMatchStatus: { in: APPROVED },
      OR: [
        { spotifyTracksById: false },
        { spotifyTracksUpdatedAt: null },
        { spotifyTracksUpdatedAt: { lt: cutoff } },
      ],
    },
    take: limit,
    orderBy: [{ spotifyTracksById: 'asc' }, { spotifyTracksUpdatedAt: { sort: 'asc', nulls: 'first' } }],
  })

  let updated = 0
  let waiting = 0
  let errors = 0
  const callsAtStart = spotifyService.callCount

  for (const artist of artists) {
    if (spotifyService.callCount - callsAtStart >= maxCalls) break
    try {
      const tracks = await spotifyService.getPopularTracks(artist.spotifyId!, 4, artist.spotifyName || artist.name)

      await prisma.artist.update({
        where: { id: artist.id },
        data: {
          spotifyPopularTracks: JSON.parse(JSON.stringify(tracks)),
          spotifyTracksUpdatedAt: new Date(),
          spotifyTracksById: true,
        },
      })

      updated++
    } catch (err) {
      if (err instanceof SpotifyReleasesUnavailableError) {
        // Only the releases lookup is refused. Keep this artist's songs as they are, and date the
        // attempt so the same artists are not first in line every week.
        waiting++
        await noteFailedSongAttempt(artist.id)
        await sleep(DELAY_BETWEEN_ARTISTS_MS)
        continue
      }
      console.error(`Failed to refresh tracks for ${artist.name}:`, err)
      errors++
      // Every further request would be refused too
      if (err instanceof SpotifyRateLimitError) return { updated, waiting, errors, rateLimited: true }
      await noteFailedSongAttempt(artist.id)
    }

    await sleep(DELAY_BETWEEN_ARTISTS_MS)
  }

  return { updated, waiting, errors, rateLimited: false }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
