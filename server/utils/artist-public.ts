const APPROVED = ['AUTO_MATCHED', 'VERIFIED']

interface MatchedArtist {
  spotifyMatchStatus: string
  musicbrainzMatchStatus: string
}

/**
 * An artist as the public may see it. A match waiting for review can be the
 * wrong act, so its Spotify player and genres and its MusicBrainz bio, tags
 * and link are left out until someone approves it.
 */
export function publicArtist<T extends MatchedArtist>(artist: T): T {
  return {
    ...artist,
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
    }),
  }
}
