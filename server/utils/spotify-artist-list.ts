import type { Prisma, SpotifyMatchStatus } from '@prisma/client'

/**
 * The filter for the admin Spotify list. The review tab also shows automatic
 * matches a re-check was unsure about: they are still in the playlists and
 * need a look.
 */
export function spotifyArtistListWhere(status: SpotifyMatchStatus | undefined, search: string): Prisma.ArtistWhereInput {
  const where: Prisma.ArtistWhereInput = {}
  if (status === 'NEEDS_REVIEW') {
    where.OR = [{ spotifyMatchStatus: 'NEEDS_REVIEW' }, { spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchFlagged: true }]
  } else if (status) {
    where.spotifyMatchStatus = status
  }
  if (search) where.name = { contains: search, mode: 'insensitive' }
  return where
}
