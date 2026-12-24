const APPROVED = ['AUTO_MATCHED', 'VERIFIED']

interface MatchedArtist {
  spotifyMatchStatus: string
  musicbrainzMatchStatus: string
}

/** Kept for the people reviewing matches: why a match was made, and what the other service says. */
const FOR_REVIEWERS = [
  'spotifyMatchSource',
  'spotifyMatchNote',
  'spotifyMatchCheckedAt',
  'spotifyMatchTriedAt',
  'spotifyMatchFlagged',
  'musicbrainzName',
  'musicbrainzSpotifyId',
  'musicbrainzMatchNote',
  'musicbrainzMatchCheckedAt',
] as const
type ForReviewers = (typeof FOR_REVIEWERS)[number]

/**
 * An artist as the public may see it. A match waiting for review can be the
 * wrong act, so its Spotify player and genres and its MusicBrainz bio, tags
 * and link are left out until someone approves it. The website and social
 * links come from the MusicBrainz match too, so they follow its status. The
 * reviewers' notes are never included.
 */
export function publicArtist<T extends MatchedArtist>(artist: T): Omit<T, ForReviewers> {
  const shown: Record<string, unknown> = {
    ...(artist as Record<string, unknown>),
    ...(!APPROVED.includes(artist.spotifyMatchStatus) && {
      spotifyId: null,
      spotifyName: null,
      spotifyPopularTracks: null,
      spotifyGenres: [],
    }),
    ...(!APPROVED.includes(artist.musicbrainzMatchStatus) && {
      musicbrainzId: null,
      musicbrainzDescription: null,
      musicbrainzTags: [],
      musicbrainzRelatedIds: [],
      website: null,
      socialLinks: null,
    }),
  }
  for (const field of FOR_REVIEWERS) delete shown[field]
  return shown as Omit<T, ForReviewers>
}

/** The artists on an event, each as the public may see it. */
export function publicEventArtists<A extends MatchedArtist, E extends { artist: A }>(eventArtists: E[]) {
  return eventArtists.map(ea => ({ ...ea, artist: publicArtist(ea.artist) }))
}
