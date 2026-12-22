/**
 * What each Spotify candidate has released, gathered from catalogue search.
 *
 * Search is used rather than the artist releases lookup because that lookup
 * has a small daily allowance of its own, which the song picker needs.
 */
import type { Release } from './judge'
import { SpotifyReleasesUnavailableError } from '../spotify/types'

/** One album or song from a catalogue search by artist name */
export interface CatalogueHit {
  artistIds: string[]
  release: string
  year: string | null
  type: string
  /** The song's title when the hit is a song, null when it is a release */
  song: string | null
}

export interface CandidateReleases {
  releases: Release[]
  songs: string[]
  /** Search found little and the lookup could not fill it in, so releases may well be missing */
  incomplete: boolean
}

/** Fetches one page of search results for an artist name (page 0 is the first) */
export type SearchCatalogue = (artistName: string, page: number) => Promise<CatalogueHit[]>

export interface ReleasesLookup {
  /** One artist's releases, from the lookup with the small daily allowance */
  fetch: (artistId: string) => Promise<Release[]>
  /** How many lookups may still be made. Shared across a run, and counted down here. */
  budget: { remaining: number }
}

const MAX_RELEASES = 10
const MAX_SONGS = 5
const MAX_PAGES = 2
/** With fewer releases than this from search, a candidate is worth a lookup */
const ENOUGH_RELEASES = 3

function addRelease(candidate: CandidateReleases, release: Release): void {
  const listed = candidate.releases.some(r => r.name === release.name)
  if (!listed && candidate.releases.length < MAX_RELEASES) candidate.releases.push(release)
}

/**
 * Search under each candidate's own name: a search for one name is dominated
 * by its most popular holder and says nothing about a candidate named
 * differently. Then, for a candidate search found little for, ask the releases
 * lookup while the budget lasts. A refused lookup is not an error here: the
 * candidate keeps what search found.
 */
export async function gatherReleases(
  candidates: { id: string; name: string }[],
  search: SearchCatalogue,
  lookup?: ReleasesLookup
): Promise<Map<string, CandidateReleases>> {
  const found = new Map<string, CandidateReleases>(candidates.map(c => [c.id, { releases: [], songs: [], incomplete: false }]))

  const byName = new Map<string, { name: string; ids: string[] }>()
  for (const c of candidates) {
    const key = c.name.trim().toLowerCase()
    const group = byName.get(key) ?? { name: c.name, ids: [] }
    group.ids.push(c.id)
    byName.set(key, group)
  }

  for (const { name, ids } of byName.values()) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const hits = await search(name, page)
      for (const hit of hits) {
        for (const id of hit.artistIds) {
          const candidate = found.get(id)
          if (!candidate) continue
          addRelease(candidate, { name: hit.release, year: hit.year, type: hit.type })
          if (hit.song && candidate.songs.length < MAX_SONGS && !candidate.songs.includes(hit.song)) {
            candidate.songs.push(hit.song)
          }
        }
      }
      // A second page only helps a candidate of this name the first page missed
      if (hits.length === 0 || ids.every(id => found.get(id)!.releases.length > 0)) break
    }
  }

  for (const c of candidates) {
    const candidate = found.get(c.id)!
    if (candidate.releases.length >= ENOUGH_RELEASES) continue
    candidate.incomplete = true
    if (!lookup || lookup.budget.remaining <= 0) continue
    lookup.budget.remaining--
    try {
      for (const release of await lookup.fetch(c.id)) addRelease(candidate, release)
      candidate.incomplete = false
    } catch (err) {
      if (!(err instanceof SpotifyReleasesUnavailableError)) throw err
      // Spotify is refusing the lookup, so there is no point asking again this run
      lookup.budget.remaining = 0
    }
  }
  return found
}
