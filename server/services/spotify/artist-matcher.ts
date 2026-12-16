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
import { SpotifyRateLimitError } from './types'
import type { Prisma, SpotifyMatchStatus } from '@prisma/client'

// Confidence thresholds
const AUTO_MATCH_THRESHOLD = 0.9  // >= 0.9 = auto-matched
const REVIEW_THRESHOLD = 0.5      // 0.5-0.9 = needs review, < 0.5 = no match

// Rate limiting
const DELAY_BETWEEN_ARTISTS_MS = 500  // Avoid hitting Spotify rate limits

export interface MatchResult {
  artistId: string
  artistName: string
  status: SpotifyMatchStatus
  spotifyId?: string
  spotifyName?: string
  confidence?: number
  error?: string
  rateLimited?: boolean
}

export interface MatchJobResult {
  processed: number
  autoMatched: number
  needsReview: number
  noMatch: number
  errors: number
  rateLimited: boolean  // Stopped early; the remaining artists stay pending for the next run
  results: MatchResult[]
}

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
 * Process a batch of pending artists
 */
export async function matchPendingArtists(
  limit = 50
): Promise<MatchJobResult> {
  if (!spotifyService.isConfigured()) {
    throw new Error('Spotify API not configured')
  }

  // Artists with upcoming shows first, since they feed the playlists, then the oldest
  const upcoming = await findPendingMusicians(limit, { startsAt: { gte: new Date() } })
  const backlog =
    upcoming.length < limit
      ? await findPendingMusicians(limit - upcoming.length, {}, upcoming.map(a => a.id))
      : []
  const pendingArtists = [...upcoming, ...backlog]

  const result: MatchJobResult = {
    processed: 0,
    autoMatched: 0,
    needsReview: 0,
    noMatch: 0,
    errors: 0,
    rateLimited: false,
    results: [],
  }

  for (const artist of pendingArtists) {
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

    // Every further request would be refused too
    if (matchResult.rateLimited) {
      result.rateLimited = true
      break
    }

    // Rate limit
    if (result.processed < pendingArtists.length) {
      await sleep(DELAY_BETWEEN_ARTISTS_MS)
    }
  }

  return result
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
    if (status === 'AUTO_MATCHED' || status === 'NEEDS_REVIEW') {
      try {
        popularTracks = await spotifyService.getPopularTracks(match.artist.id, 4, match.artist.name)
      } catch (err) {
        if (err instanceof SpotifyRateLimitError) throw err
        console.warn(`Failed to get tracks for ${artistName}:`, err)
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
        spotifyPopularTracks: popularTracks ? JSON.parse(JSON.stringify(popularTracks)) : undefined,
        spotifyTracksUpdatedAt: popularTracks ? new Date() : null,
      },
    })

    return {
      artistId,
      artistName,
      status,
      spotifyId: match.artist.id,
      spotifyName: match.artist.name,
      confidence: match.confidence,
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
        spotifyPopularTracks: popularTracks ? JSON.parse(JSON.stringify(popularTracks)) : undefined,
        spotifyTracksUpdatedAt: popularTracks ? new Date() : null,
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
 * Refresh popular tracks for all matched artists
 * (Run monthly or so)
 */
export async function refreshPopularTracks(
  olderThanDays = 30,
  limit = 100
): Promise<{ updated: number; errors: number }> {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - olderThanDays)

  const artists = await prisma.artist.findMany({
    where: {
      spotifyId: { not: null },
      spotifyMatchStatus: { in: ['AUTO_MATCHED', 'VERIFIED'] },
      OR: [
        { spotifyTracksUpdatedAt: null },
        { spotifyTracksUpdatedAt: { lt: cutoff } },
      ],
    },
    take: limit,
  })

  let updated = 0
  let errors = 0

  for (const artist of artists) {
    try {
      const tracks = await spotifyService.getPopularTracks(artist.spotifyId!, 4, artist.spotifyName || artist.name)

      await prisma.artist.update({
        where: { id: artist.id },
        data: {
          spotifyPopularTracks: JSON.parse(JSON.stringify(tracks)),
          spotifyTracksUpdatedAt: new Date(),
        },
      })

      updated++
    } catch (err) {
      console.error(`Failed to refresh tracks for ${artist.name}:`, err)
      errors++
    }

    await sleep(DELAY_BETWEEN_ARTISTS_MS)
  }

  return { updated, errors }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
