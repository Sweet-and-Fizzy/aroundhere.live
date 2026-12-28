/**
 * Spotify API Types
 */

export interface SpotifyArtist {
  id: string
  name: string
  uri: string
  // Spotify stopped returning genres on artist objects for apps like ours
  genres?: string[]
  images: SpotifyImage[]
  external_urls: {
    spotify: string
  }
}

export interface SpotifyImage {
  url: string
  height: number
  width: number
}

export interface SpotifyTrack {
  id: string
  name: string
  uri: string
  duration_ms: number
  album: {
    id: string
    name: string
    images: SpotifyImage[]
  }
  artists: {
    id: string
    name: string
  }[]
  external_urls: {
    spotify: string
  }
}

/** The parts of a track that search results and album listings both carry */
export type SpotifyTrackSummary = Pick<SpotifyTrack, 'id' | 'name' | 'uri' | 'duration_ms' | 'artists'>

export interface SpotifySearchResult {
  artists: {
    items: SpotifyArtist[]
    total: number
  }
}

export interface SpotifyPlaylist {
  id: string
  name: string
  description: string
  uri: string
  tracks: {
    total: number
    items: {
      track: SpotifyTrack
      added_at: string
    }[]
  }
  external_urls: {
    spotify: string
  }
}

export interface SpotifyTokenResponse {
  access_token: string
  token_type: string
  expires_in: number
  refresh_token?: string
  scope?: string
}

export interface SpotifyUserProfile {
  id: string
  display_name: string
  email: string
  external_urls: {
    spotify: string
  }
}

export interface ArtistMatch {
  artist: SpotifyArtist
  confidence: number
}

export interface PopularTrack {
  trackId: string
  name: string
  uri: string
  durationMs: number
}

/** Spotify refused the request because of a rate limit or used-up quota */
export class SpotifyRateLimitError extends Error {}

/** Spotify does not offer this lookup to this app (403 or 404), so the caller uses another */
export class SpotifyEndpointUnavailableError extends Error {}

/**
 * Spotify is refusing the releases lookup, which has its own small daily
 * allowance, so an artist's songs could not be filled out. Search and other
 * requests still work. `partial` holds the songs found before the refusal.
 */
export class SpotifyReleasesUnavailableError extends Error {
  constructor(public readonly partial: PopularTrack[]) {
    super('Spotify is refusing release lookups for now')
  }
}
