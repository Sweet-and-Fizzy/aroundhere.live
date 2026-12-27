const APPROVED = ['AUTO_MATCHED', 'VERIFIED']

interface MatchedArtist {
  spotifyMatchStatus: string
  musicbrainzMatchStatus: string
  spotifyId?: string | null
  spotifyPhotoUrl?: string | null
  spotifyPhotoFor?: string | null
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
/** Bookkeeping for the nightly photo step: which Spotify artist a photo is of, and when */
const PHOTO_BOOKKEEPING = ['spotifyPhotoFor', 'spotifyPhotoFetchedAt'] as const
type ForReviewers = (typeof FOR_REVIEWERS)[number] | (typeof PHOTO_BOOKKEEPING)[number]

/**
 * An artist as the public may see it. A match waiting for review can be the
 * wrong act, so its Spotify player and genres and its MusicBrainz bio, tags
 * and link are left out until someone approves it. The website and social
 * links come from the MusicBrainz match too, so they follow its status. The
 * reviewers' notes are never included. A photo shows only while it belongs
 * to the current approved match, so a corrected match never shows the photo
 * of the act it replaced.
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
    ...('spotifyPhotoUrl' in artist && !(APPROVED.includes(artist.spotifyMatchStatus)
      && artist.spotifyPhotoFor && artist.spotifyPhotoFor === artist.spotifyId) && {
      spotifyPhotoUrl: null,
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
  for (const field of [...FOR_REVIEWERS, ...PHOTO_BOOKKEEPING]) delete shown[field]
  return shown as Omit<T, ForReviewers>
}

/** The artists on an event, each as the public may see it. */
export function publicEventArtists<A extends MatchedArtist, E extends { artist: A }>(eventArtists: E[]) {
  return eventArtists.map(ea => ({ ...ea, artist: publicArtist(ea.artist) }))
}
