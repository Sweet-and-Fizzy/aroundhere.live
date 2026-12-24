/**
 * MusicBrainz Service
 *
 * Handles all MusicBrainz API interactions:
 * - Artist search (the caller scores the names)
 * - Artist data retrieval (tags, relations, description)
 * - Rate limiting (1 request per second max)
 * - Waiting and trying again when MusicBrainz is busy
 */

import type {
  MusicBrainzArtist,
  MusicBrainzSearchResult,
  MusicBrainzArtistData,
} from './types'

export * from './types'

const SPOTIFY_ARTIST_LINK = /^https?:\/\/open\.spotify\.com\/artist\/([A-Za-z0-9]+)/
const MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2'
const USER_AGENT = 'AroundHere/1.0 (contact@aroundhere.live)'

// Rate limiting: MusicBrainz requires max 1 request per second
// With authentication token, can go slightly faster but we stay conservative
let lastRequestTime = 0
const MIN_REQUEST_INTERVAL_MS = 1100 // Slightly over 1 second to be safe

const REQUEST_TIMEOUT_MS = 15_000
// MusicBrainz answers 503 when it is busy, which is often, and 429 when asked too fast.
// Each wait is before one more try.
const BUSY_STATUSES = [429, 500, 502, 503, 504]
const BLOCKED = 403
const WAITS_WHEN_BUSY_MS = [2000, 5000, 10000]

/**
 * MusicBrainz could not be reached, did not answer in time or readably, has
 * blocked us, or was still busy after every retry. Nothing is known about the artist asked for.
 */
export class MusicBrainzUnavailableError extends Error {}

class MusicBrainzHttpError extends Error {
  constructor(public status: number, body: string) {
    super(`MusicBrainz API error: ${status} - ${body}`)
  }
}

class MusicBrainzService {
  private token: string | null

  constructor() {
    this.token = process.env.MUSICBRAINZ_TOKEN || null
  }

  /**
   * Check if the service has an auth token configured
   */
  hasToken(): boolean {
    return !!this.token
  }

  /**
   * Ensure we don't exceed rate limits
   */
  private async rateLimit(): Promise<void> {
    const wait = MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestTime)
    // Never longer than the interval itself, whatever the clock has done since the last request
    if (wait > 0) await sleep(Math.min(wait, MIN_REQUEST_INTERVAL_MS))
    lastRequestTime = Date.now()
  }

  /**
   * Make a request to the MusicBrainz API
   */
  private async request<T>(endpoint: string, params: Record<string, string> = {}): Promise<T> {
    await this.rateLimit()

    const url = new URL(`${MUSICBRAINZ_API_BASE}${endpoint}`)
    url.searchParams.set('fmt', 'json')
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value)
    }

    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    }

    // Add auth token if available (for higher rate limits)
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`
    }

    for (let attempt = 0; ; attempt++) {
      // The timeout covers reading the answer too, so that is inside: an answer that stalls
      // part way, or is an error page instead of JSON, is MusicBrainz's trouble and not the artist's
      let status: number
      let errorText: string
      try {
        const response = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        if (response.ok) return await response.json() as T
        status = response.status
        errorText = await response.text()
      } catch (err) {
        throw new MusicBrainzUnavailableError(`MusicBrainz could not be reached: ${err instanceof Error ? err.message : err}`)
      }

      // We are blocked. Asking again, for this artist or the next, only makes that worse
      if (status === BLOCKED) throw new MusicBrainzUnavailableError(`MusicBrainz API error: ${status} - ${errorText}`)
      if (!BUSY_STATUSES.includes(status)) throw new MusicBrainzHttpError(status, errorText)

      const wait = WAITS_WHEN_BUSY_MS[attempt]
      if (wait === undefined) {
        throw new MusicBrainzUnavailableError(`MusicBrainz API error: ${status} - ${errorText}`)
      }
      await sleep(wait)
      await this.rateLimit()
    }
  }

  /**
   * Search for an artist by name
   */
  async searchArtist(name: string, limit = 10): Promise<MusicBrainzArtist[]> {
    // Escape special Lucene query characters but allow fuzzy matching
    const escapedName = name.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, '\\$&')

    // Use unquoted query for fuzzy matching - MusicBrainz will match partial names
    // Also search aliases which catches alternate names/spellings
    const result = await this.request<MusicBrainzSearchResult>('/artist', {
      query: `artist:${escapedName}* OR alias:${escapedName}*`,
      limit: String(limit),
    })

    return result.artists || []
  }

  /**
   * Get detailed artist info by MusicBrainz ID
   */
  async getArtist(mbid: string): Promise<MusicBrainzArtist | null> {
    try {
      const artist = await this.request<MusicBrainzArtist>(`/artist/${mbid}`, {
        inc: 'tags+url-rels+artist-rels',
      })
      return artist
    } catch (err) {
      if (err instanceof MusicBrainzHttpError && err.status === 404) {
        return null
      }
      throw err
    }
  }

  /**
   * Fetch full artist data including tags, relations, and URLs
   */
  async fetchArtistData(mbid: string): Promise<MusicBrainzArtistData | null> {
    const artist = await this.getArtist(mbid)

    if (!artist) {
      return null
    }

    // Extract tags (sorted by count)
    const tags = (artist.tags || [])
      .sort((a, b) => b.count - a.count)
      .map(t => t.name)
      .slice(0, 20) // Limit to top 20 tags

    // Extract related artists from relations
    const relatedArtistIds: string[] = []
    const urls: MusicBrainzArtistData['urls'] = {}
    const socialLinks: MusicBrainzArtistData['socialLinks'] = {}
    const spotifyIds = new Set<string>()

    for (const rel of artist.relations || []) {
      // Related artists
      if (rel.artist && rel.type !== 'is person') {
        relatedArtistIds.push(rel.artist.id)
      }

      // URLs
      if (rel.url?.resource) {
        const url = rel.url.resource

        const spotifyId = url.match(SPOTIFY_ARTIST_LINK)?.[1]
        if (spotifyId && !rel.ended) spotifyIds.add(spotifyId)

        // Official website
        if (rel.type === 'official homepage') {
          urls.official = url
        }
        // Wikipedia/Wikidata
        else if (url.includes('wikipedia.org')) {
          urls.wikipedia = url
        } else if (url.includes('wikidata.org')) {
          urls.wikidata = url
        }
        // Music platforms
        else if (url.includes('discogs.com')) {
          urls.discogs = url
        } else if (url.includes('bandcamp.com')) {
          urls.bandcamp = url
        } else if (url.includes('soundcloud.com')) {
          urls.soundcloud = url
        }
        // Social links (from "social network" relation type)
        else if (rel.type === 'social network') {
          if (url.includes('instagram.com')) {
            socialLinks.instagram = url
          } else if (url.includes('facebook.com')) {
            socialLinks.facebook = url
          } else if (url.includes('twitter.com') || url.includes('x.com')) {
            socialLinks.twitter = url
          } else if (url.includes('youtube.com')) {
            socialLinks.youtube = url
          } else if (url.includes('tiktok.com')) {
            socialLinks.tiktok = url
          }
        }
      }
    }

    return {
      id: artist.id,
      name: artist.name,
      disambiguation: artist.disambiguation,
      type: artist.type,
      country: artist.country,
      beginArea: artist['begin-area']?.name,
      tags,
      relatedArtistIds: [...new Set(relatedArtistIds)], // Dedupe
      // Two profiles could be two acts filed under one entry, so neither is taken
      spotifyId: spotifyIds.size === 1 ? [...spotifyIds][0]! : null,
      urls,
      socialLinks,
    }
  }

  /**
   * Fetch Wikipedia description via Wikidata
   * Gets the full article intro (multiple paragraphs) not just the summary
   */
  async fetchWikipediaDescription(wikidataUrl: string): Promise<string | null> {
    try {
      // Extract Wikidata ID from URL (e.g., "https://www.wikidata.org/wiki/Q1182489" -> "Q1182489")
      const wikidataId = wikidataUrl.split('/').pop()
      if (!wikidataId) return null

      // Fetch from Wikidata API to get Wikipedia article title
      const wikidataResponse = await fetch(
        `https://www.wikidata.org/wiki/Special:EntityData/${wikidataId}.json`,
        { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
      )

      if (!wikidataResponse.ok) return null

      const wikidataData = await wikidataResponse.json()
      const entity = wikidataData.entities?.[wikidataId]

      // Get English Wikipedia article title
      const enWikiTitle = entity?.sitelinks?.enwiki?.title
      if (!enWikiTitle) return null

      // Fetch full Wikipedia article extract using MediaWiki API
      // exintro=false gets full article, explaintext=true gets plain text
      const wikiResponse = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(enWikiTitle)}&prop=extracts&exintro=true&explaintext=true&format=json`,
        { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
      )

      if (!wikiResponse.ok) return null

      const wikiData = await wikiResponse.json()
      const pages = wikiData.query?.pages
      if (!pages) return null

      // Get the first (and only) page result
      const pageIds = Object.keys(pages)
      const pageId = pageIds[0]
      if (!pageId) return null
      const extract = pages[pageId]?.extract

      if (!extract) return null

      // Clean up the extract - remove excessive newlines, trim
      return extract
        .replace(/\n{3,}/g, '\n\n') // Max 2 newlines in a row
        .trim()
        .slice(0, 2000) // Limit to 2000 chars to avoid huge bios
    } catch (err) {
      console.error('Error fetching Wikipedia description:', err)
      return null
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Singleton instance
export const musicBrainzService = new MusicBrainzService()
