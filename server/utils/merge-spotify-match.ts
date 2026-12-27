import type { Prisma, SpotifyMatchStatus } from '@prisma/client'
import { PHOTO_FIELDS_CLEARED } from '../services/spotify/artist-photo'

interface SpotifyMatchFields {
  spotifyId: string | null
  spotifyName: string | null
  spotifyMatchConfidence: number | null
  spotifyMatchStatus: SpotifyMatchStatus
  spotifyPopularTracks: Prisma.JsonValue | null
  spotifyTracksUpdatedAt: Date | null
  spotifyTracksById: boolean
  spotifyMatchSource: string | null
  spotifyMatchNote: string | null
  spotifyMatchCheckedAt: Date | null
  spotifyMatchFlagged: boolean
}

/**
 * What to write on the artist that survives a merge when it takes over the
 * other's Spotify match. The decision travels with the match: who made it,
 * why, whether it has been re-checked and whether it is flagged. Otherwise
 * the survivor would show its own old note against someone else's match.
 * The photo is not carried: the nightly step fetches the carried match's photo.
 */
export function spotifyMatchToCarry(source: SpotifyMatchFields) {
  return {
    spotifyId: source.spotifyId,
    spotifyName: source.spotifyName,
    spotifyMatchConfidence: source.spotifyMatchConfidence,
    spotifyMatchStatus: source.spotifyMatchStatus,
    spotifyPopularTracks: (source.spotifyPopularTracks ?? undefined) as Prisma.InputJsonValue | undefined,
    spotifyTracksUpdatedAt: source.spotifyTracksUpdatedAt,
    spotifyTracksById: source.spotifyTracksById,
    spotifyMatchSource: source.spotifyMatchSource,
    spotifyMatchNote: source.spotifyMatchNote,
    spotifyMatchCheckedAt: source.spotifyMatchCheckedAt,
    spotifyMatchFlagged: source.spotifyMatchFlagged,
    ...PHOTO_FIELDS_CLEARED,
  }
}
