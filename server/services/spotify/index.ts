/**
 * Spotify Service
 *
 * Handles all Spotify API interactions:
 * - Client credentials auth for search/read operations
 * - OAuth flow for playlist management
 * - Artist search with fuzzy matching
 * - Top tracks retrieval
 * - Playlist management
 */

import { Buffer } from 'node:buffer'
import { prisma } from '../../utils/prisma'
import { nameConfidence } from '../artist-match/name-confidence'
import type { CatalogueHit } from '../artist-match/evidence'
import type { Release } from '../artist-match/judge'
import { SpotifyEndpointUnavailableError, SpotifyRateLimitError, SpotifyReleasesUnavailableError } from './types'
import type {
  SpotifyArtist,
  SpotifyTrack,
  SpotifyTrackSummary,
  SpotifySearchResult,
  SpotifyTokenResponse,
  SpotifyUserProfile,
  SpotifyPlaylist,
  ArtistMatch,
  PopularTrack,
} from './types'

export * from './types'

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1'
const SPOTIFY_ACCOUNTS_BASE = 'https://accounts.spotify.com'

// Scopes needed for playlist management
const OAUTH_SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
].join(' ')

async function requestError(response: Response, what: string): Promise<Error> {
  // How long Spotify asks us to wait tells a short burst limit from a used-up daily quota
  const wait = response.headers.get('Retry-After')
  const message = `${what}${wait ? ` (Retry-After ${wait}s)` : ''}: ${await response.text()}`
  return response.status === 429 ? new SpotifyRateLimitError(message) : new Error(message)
}

/** The most results Spotify's search gives per request */
const SEARCH_PAGE = 10

interface SearchAlbum {
  name: string
  album_type?: string
  release_date?: string
  artists?: { id: string }[]
}

class SpotifyService {
  private clientId: string | null
  private clientSecret: string | null
  private clientCredentialsToken: string | null = null
  private clientCredentialsExpiry: Date | null = null
  private calls = 0
  private photoCalls = 0
  private releasesRefusedUntil = 0

  constructor() {
    this.clientId = process.env.SPOTIFY_CLIENT_ID || null
    this.clientSecret = process.env.SPOTIFY_CLIENT_SECRET || null
  }

  /** Catalogue requests made since the server started, so a job can stay within a budget */
  get callCount(): number {
    return this.calls
  }

  /** The photo step's requests, kept apart so they never use up the matcher's budget */
  get photoCallCount(): number {
    return this.photoCalls
  }

  /** A catalogue read using the app's own token, counted against the budget it is for */
  private async catalogue(path: string, meter: 'main' | 'photos' = 'main'): Promise<Response> {
    const token = await this.getClientCredentialsToken()
    if (meter === 'photos') this.photoCalls++
    else this.calls++
    return fetch(`${SPOTIFY_API_BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } })
  }

  /**
   * Check if service is configured
   */
  isConfigured(): boolean {
    return !!(this.clientId && this.clientSecret)
  }

  /**
   * Get the OAuth authorization URL for initial setup
   */
  getAuthorizationUrl(redirectUri: string, state: string): string {
    if (!this.clientId) {
      throw new Error('Spotify client ID not configured')
    }

    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: OAUTH_SCOPES,
      state,
    })

    return `${SPOTIFY_ACCOUNTS_BASE}/authorize?${params.toString()}`
  }

  /**
   * Exchange authorization code for tokens (OAuth flow)
   */
  async exchangeCodeForTokens(
    code: string,
    redirectUri: string
  ): Promise<SpotifyTokenResponse> {
    if (!this.clientId || !this.clientSecret) {
      throw new Error('Spotify credentials not configured')
    }

    const response = await fetch(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(
          `${this.clientId}:${this.clientSecret}`
        ).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Failed to exchange code: ${error}`)
    }

    const tokens: SpotifyTokenResponse = await response.json()

    // Store tokens in database
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000)

    await prisma.spotifyAuth.upsert({
      where: { id: 'spotify_auth' },
      create: {
        id: 'spotify_auth',
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token!,
        expiresAt,
        scope: tokens.scope || OAUTH_SCOPES,
      },
      update: {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token!,
        expiresAt,
        scope: tokens.scope || OAUTH_SCOPES,
      },
    })

    // Fetch and store user ID
    const profile = await this.getCurrentUserProfile(tokens.access_token)
    await prisma.spotifyAuth.update({
      where: { id: 'spotify_auth' },
      data: { userId: profile.id },
    })

    return tokens
  }

  /**
   * Get client credentials token (for search/read operations)
   */
  private async getClientCredentialsToken(): Promise<string> {
    // Return cached token if still valid
    if (
      this.clientCredentialsToken &&
      this.clientCredentialsExpiry &&
      this.clientCredentialsExpiry > new Date()
    ) {
      return this.clientCredentialsToken
    }

    if (!this.clientId || !this.clientSecret) {
      throw new Error('Spotify credentials not configured')
    }

    const response = await fetch(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(
          `${this.clientId}:${this.clientSecret}`
        ).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Failed to get client credentials: ${error}`)
    }

    const data: SpotifyTokenResponse = await response.json()

    this.clientCredentialsToken = data.access_token
    // Expire 5 minutes early to be safe
    this.clientCredentialsExpiry = new Date(
      Date.now() + (data.expires_in - 300) * 1000
    )

    return data.access_token
  }

  /**
   * Get OAuth token for playlist operations (auto-refreshes if needed)
   */
  private async getOAuthToken(): Promise<string> {
    const auth = await prisma.spotifyAuth.findUnique({
      where: { id: 'spotify_auth' },
    })

    if (!auth) {
      throw new Error('Spotify not authorized. Please complete OAuth setup.')
    }

    // Check if token is still valid (with 5 min buffer)
    if (auth.expiresAt > new Date(Date.now() + 5 * 60 * 1000)) {
      return auth.accessToken
    }

    // Refresh the token
    return this.refreshAccessToken(auth.refreshToken)
  }

  /**
   * Refresh an expired access token
   */
  private async refreshAccessToken(refreshToken: string): Promise<string> {
    if (!this.clientId || !this.clientSecret) {
      throw new Error('Spotify credentials not configured')
    }

    const response = await fetch(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(
          `${this.clientId}:${this.clientSecret}`
        ).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Failed to refresh token: ${error}`)
    }

    const data: SpotifyTokenResponse = await response.json()
    const expiresAt = new Date(Date.now() + data.expires_in * 1000)

    // Update stored tokens
    await prisma.spotifyAuth.update({
      where: { id: 'spotify_auth' },
      data: {
        accessToken: data.access_token,
        // Spotify may return a new refresh token
        ...(data.refresh_token && { refreshToken: data.refresh_token }),
        expiresAt,
      },
    })

    return data.access_token
  }

  /**
   * Check if OAuth is set up
   */
  async isOAuthConfigured(): Promise<boolean> {
    const auth = await prisma.spotifyAuth.findUnique({
      where: { id: 'spotify_auth' },
    })
    return !!auth
  }

  /**
   * Get current user profile
   */
  private async getCurrentUserProfile(
    accessToken: string
  ): Promise<SpotifyUserProfile> {
    const response = await fetch(`${SPOTIFY_API_BASE}/me`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    if (!response.ok) {
      throw new Error('Failed to get user profile')
    }

    return response.json()
  }

  // ============================================
  // Artist Search & Matching
  // ============================================

  /**
   * Get an artist by their Spotify ID
   */
  async getArtistById(artistId: string, meter: 'main' | 'photos' = 'main'): Promise<SpotifyArtist | null> {
    const response = await this.catalogue(`/artists/${artistId}`, meter)

    if (!response.ok) {
      if (response.status === 404) {
        return null
      }
      throw await requestError(response, 'Get artist failed')
    }

    const artist = await response.json()
    return {
      id: artist.id,
      name: artist.name,
      genres: artist.genres,
      images: artist.images,
      external_urls: artist.external_urls,
      uri: artist.uri,
    }
  }

  /**
   * Up to 50 artists in one call, each in the order asked, or null where
   * Spotify does not know the id. Spotify took this lookup away from
   * development-mode apps in February 2026 and later listed it as back for
   * the Personal tier, so a refusal is reported for the caller to fall back.
   */
  async getSeveralArtists(ids: string[]): Promise<(SpotifyArtist | null)[]> {
    if (ids.length === 0) return []
    if (ids.length > 50) throw new Error('Spotify looks up at most 50 artists at once')
    // Only the photo step asks for several at once
    const response = await this.catalogue(`/artists?ids=${ids.map(encodeURIComponent).join(',')}`, 'photos')
    if (response.status === 403 || response.status === 404) {
      throw new SpotifyEndpointUnavailableError(`Several-artists lookup refused (${response.status})`)
    }
    if (!response.ok) throw await requestError(response, 'Get several artists failed')
    const data = await response.json() as { artists?: (SpotifyArtist | null)[] }
    return ids.map((_, i) => {
      const artist = data.artists?.[i]
      return artist
        ? { id: artist.id, name: artist.name, genres: artist.genres, images: artist.images ?? [], external_urls: artist.external_urls, uri: artist.uri }
        : null
    })
  }

  /**
   * Search for an artist by name
   */
  async searchArtist(name: string, limit = 5): Promise<SpotifyArtist[]> {
    const params = new URLSearchParams({
      q: name,
      type: 'artist',
      limit: limit.toString(),
    })

    const response = await this.catalogue(`/search?${params.toString()}`)

    if (!response.ok) {
      throw await requestError(response, 'Artist search failed')
    }

    const data: SpotifySearchResult = await response.json()
    return data.artists.items
  }

  /**
   * Search and match an artist with confidence scoring
   */
  async matchArtist(name: string): Promise<ArtistMatch | null> {
    const results = await this.searchArtist(name, 5)

    if (results.length === 0) {
      return null
    }

    // Calculate confidence for each result
    const matches: ArtistMatch[] = results.map((artist) => ({
      artist,
      confidence: nameConfidence(name, artist.name),
    }))

    // Sort by confidence
    matches.sort((a, b) => b.confidence - a.confidence)

    const bestMatch = matches[0]

    // Only return if there's some reasonable confidence
    if (!bestMatch || bestMatch.confidence < 0.3) {
      return null
    }

    return bestMatch
  }

  // ============================================
  // Top Tracks
  // ============================================

  /**
   * Up to `count` songs by this artist: the ones Spotify ranks first for their
   * name, then their own releases, newest first. Only songs carrying the
   * artist's ID are kept, because several artists can share a name.
   * (Spotify removed /artists/{id}/top-tracks.)
   */
  async getPopularTracks(
    artistId: string,
    count = 4,
    artistName?: string
  ): Promise<PopularTrack[]> {
    // If no artist name provided, look it up
    if (!artistName) {
      const artist = await this.getArtistById(artistId)
      if (!artist) throw new Error(`Artist ${artistId} not found`)
      artistName = artist.name
    }

    const picked: PopularTrack[] = []
    const seen = new Set<string>()
    const pick = (tracks: SpotifyTrackSummary[]) => {
      for (const track of tracks) {
        if (picked.length >= count) return
        const key = track.name.toLowerCase()
        if (seen.has(key) || !track.artists.some(a => a.id === artistId)) continue
        seen.add(key)
        picked.push({ trackId: track.id, name: track.name, uri: track.uri, durationMs: track.duration_ms })
      }
    }

    // Search results come most popular first, and 10 is the most Spotify allows
    const params = new URLSearchParams({ q: `artist:"${artistName}"`, type: 'track', limit: '10' })
    const search = await this.catalogue(`/search?${params.toString()}`)
    if (!search.ok) throw await requestError(search, 'Failed to search tracks')
    const found = await search.json() as { tracks?: { items: SpotifyTrackSummary[] } }
    pick(found.tracks?.items || [])
    if (picked.length >= count) return picked

    // The releases lookup has its own allowance. Once refused, leave it alone until Spotify says to come back.
    if (Date.now() < this.releasesRefusedUntil) throw new SpotifyReleasesUnavailableError(picked)

    const albumList = await this.catalogue(`/artists/${artistId}/albums?include_groups=album,single&limit=10`)
    if (albumList.status === 429) throw this.releasesRefused(albumList, picked)
    if (!albumList.ok) throw await requestError(albumList, 'Failed to list releases')
    const albumIds = ((await albumList.json()) as { items?: { id: string }[] }).items?.map(a => a.id) || []
    if (albumIds.length === 0) return picked

    const albums = await this.catalogue(`/albums?ids=${albumIds.join(',')}`)
    if (albums.status === 429) throw this.releasesRefused(albums, picked)
    if (!albums.ok) throw await requestError(albums, 'Failed to get releases')
    const releases = (await albums.json()) as { albums?: ({ tracks?: { items: SpotifyTrackSummary[] } } | null)[] }
    for (const album of releases.albums || []) pick(album?.tracks?.items || [])

    return picked
  }

  /**
   * One page of albums and songs for an artist name, most popular first. The
   * search is loose about the name, so callers match on the artist IDs.
   */
  async searchCatalogue(artistName: string, page: number): Promise<CatalogueHit[]> {
    const params = new URLSearchParams({
      q: `artist:"${artistName.replace(/"/g, '')}"`,
      type: 'album,track',
      limit: String(SEARCH_PAGE),
      offset: String(page * SEARCH_PAGE),
    })
    const response = await this.catalogue(`/search?${params.toString()}`)
    if (!response.ok) throw await requestError(response, 'Failed to search the catalogue')
    const found = await response.json() as {
      albums?: { items: (SearchAlbum | null)[] }
      tracks?: { items: ({ name: string; artists: { id: string }[]; album?: SearchAlbum } | null)[] }
    }
    const release = (album: SearchAlbum) => ({
      release: album.name,
      year: album.release_date?.slice(0, 4) ?? null,
      type: album.album_type ?? 'album',
    })
    const hits: CatalogueHit[] = []
    for (const album of found.albums?.items ?? []) {
      if (album) hits.push({ artistIds: (album.artists ?? []).map(a => a.id), ...release(album), song: null })
    }
    for (const track of found.tracks?.items ?? []) {
      if (track?.album) hits.push({ artistIds: track.artists.map(a => a.id), ...release(track.album), song: track.name })
    }
    return hits
  }

  /**
   * Up to ten of an artist's albums and singles. This is the lookup with the
   * small daily allowance: throws SpotifyReleasesUnavailableError when refused.
   */
  async getArtistReleases(artistId: string): Promise<Release[]> {
    if (Date.now() < this.releasesRefusedUntil) throw new SpotifyReleasesUnavailableError([])
    const response = await this.catalogue(`/artists/${artistId}/albums?include_groups=album,single&limit=${SEARCH_PAGE}`)
    if (response.status === 429) throw this.releasesRefused(response, [])
    if (!response.ok) throw await requestError(response, 'Failed to list releases')
    const found = await response.json() as { items?: (SearchAlbum | null)[] }
    return (found.items ?? []).flatMap(album => album
      ? [{ name: album.name, year: album.release_date?.slice(0, 4) ?? null, type: album.album_type ?? 'album' }]
      : [])
  }

  /**
   * Note how long Spotify asked us to stay away from the releases lookup: an
   * hour if it did not say, and never more than twelve. A refusal at 5:01 with a
   * day's wait would otherwise still be in force when the next night's job starts.
   */
  private releasesRefused(response: Response, picked: PopularTrack[]): SpotifyReleasesUnavailableError {
    const asked = Number(response.headers.get('retry-after'))
    const seconds = Math.min(asked > 0 ? asked : 3600, 12 * 3600)
    this.releasesRefusedUntil = Date.now() + seconds * 1000
    console.warn(`[Spotify] Releases lookup refused until ${new Date(this.releasesRefusedUntil).toISOString()}`)
    return new SpotifyReleasesUnavailableError(picked)
  }

  // ============================================
  // Playlist Management (requires OAuth)
  // ============================================

  /**
   * Get a playlist's current tracks
   */
  async getPlaylistTracks(playlistId: string): Promise<SpotifyTrack[]> {
    const token = await this.getOAuthToken()
    const tracks: SpotifyTrack[] = []
    let url: string | null =
      `${SPOTIFY_API_BASE}/playlists/${playlistId}/items?limit=100`

    while (url) {
      const response: Response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      if (!response.ok) {
        const error = await response.text()
        throw new Error(`Failed to get playlist tracks: ${error}`)
      }

      // `track` is deprecated in favor of `item` on the /items endpoints
      const data = await response.json() as { items: { item?: SpotifyTrack; track?: SpotifyTrack }[]; next: string | null }
      tracks.push(...data.items.map((entry) => entry.item ?? entry.track).filter((t): t is SpotifyTrack => !!t))
      url = data.next
    }

    return tracks
  }

  /**
   * Add tracks to a playlist
   */
  async addTracksToPlaylist(
    playlistId: string,
    trackUris: string[]
  ): Promise<void> {
    if (trackUris.length === 0) return

    const token = await this.getOAuthToken()

    // Spotify allows max 100 tracks per request
    for (let i = 0; i < trackUris.length; i += 100) {
      const batch = trackUris.slice(i, i + 100)

      const response = await fetch(
        `${SPOTIFY_API_BASE}/playlists/${playlistId}/items`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uris: batch }),
        }
      )

      if (!response.ok) {
        const error = await response.text()
        throw new Error(`Failed to add tracks: ${error}`)
      }
    }
  }

  /**
   * Remove tracks from a playlist
   */
  async removeTracksFromPlaylist(
    playlistId: string,
    trackUris: string[]
  ): Promise<void> {
    if (trackUris.length === 0) return

    const token = await this.getOAuthToken()

    // Spotify allows max 100 tracks per request
    for (let i = 0; i < trackUris.length; i += 100) {
      const batch = trackUris.slice(i, i + 100)

      const response = await fetch(
        `${SPOTIFY_API_BASE}/playlists/${playlistId}/items`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          // The /items endpoints take `items`; the old /tracks body key `tracks` is rejected with "No uris provided"
          body: JSON.stringify({
            items: batch.map((uri) => ({ uri })),
          }),
        }
      )

      if (!response.ok) {
        const error = await response.text()
        throw new Error(`Failed to remove tracks: ${error}`)
      }
    }
  }

  /**
   * Replace all tracks in a playlist (for reordering)
   */
  async replacePlaylistTracks(
    playlistId: string,
    trackUris: string[]
  ): Promise<void> {
    const token = await this.getOAuthToken()

    // First request can have up to 100 URIs
    const firstBatch = trackUris.slice(0, 100)
    const remaining = trackUris.slice(100)

    const response = await fetch(
      `${SPOTIFY_API_BASE}/playlists/${playlistId}/items`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uris: firstBatch }),
      }
    )

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Failed to replace tracks: ${error}`)
    }

    // Add remaining tracks if any
    if (remaining.length > 0) {
      await this.addTracksToPlaylist(playlistId, remaining)
    }
  }

  /**
   * Get playlist details
   */
  async getPlaylist(playlistId: string): Promise<SpotifyPlaylist> {
    const token = await this.getOAuthToken()

    const response = await fetch(
      `${SPOTIFY_API_BASE}/playlists/${playlistId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    )

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Failed to get playlist: ${error}`)
    }

    return response.json()
  }
}

// Singleton instance
const globalForSpotify = globalThis as unknown as {
  spotifyService: SpotifyService | undefined
}

export const spotifyService =
  globalForSpotify.spotifyService ?? new SpotifyService()

if (process.env.NODE_ENV !== 'production') {
  globalForSpotify.spotifyService = spotifyService
}

export default spotifyService
