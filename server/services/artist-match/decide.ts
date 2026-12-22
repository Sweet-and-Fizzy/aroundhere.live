/**
 * Decides an artist's Spotify match: the name rules first, then, for a
 * doubtful match, the AI check on what each candidate has released.
 * Nothing is written here; the caller acts on the decision.
 */
import { decideByRules, scoreCandidates, type Candidate, type MusicBrainzSide } from './rules'
import { gatherReleases, type ReleasesLookup, type SearchCatalogue } from './evidence'
import type { EventEvidence, JudgeInput, Verdict } from './judge'

export interface DecideInput {
  artistName: string
  isTribute: boolean
  hasUpcomingShow: boolean
  events: EventEvidence[]
  musicbrainz: MusicBrainzSide | null
}

export interface DecideDeps {
  /** Up to ten Spotify artists for a name */
  searchArtists: (name: string) => Promise<{ id: string; name: string }[]>
  searchCatalogue: SearchCatalogue
  lookup?: ReleasesLookup
  /** Throws when the AI cannot be reached */
  judge: (input: JudgeInput) => Promise<Verdict>
}

export type MatchSource = 'name' | 'ai' | 'musicbrainz'

export type Decision =
  | { outcome: 'accept'; candidate: Candidate; source: MatchSource; note: string }
  /** Could not be settled. `candidate` is the best by name; `considered` are the Spotify artists weighed. */
  | { outcome: 'unsure'; candidate: Candidate; note: string; byAi: boolean; considered: string[] }
  /**
   * Not on Spotify, as far as we can tell. `candidate` is the best by name, if there was one;
   * `incomplete` are the candidates judged without their full releases.
   */
  | { outcome: 'none'; candidate: Candidate | null; note: string; byAi: boolean; considered: string[]; incomplete: string[] }

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export async function decideMatch(input: DecideInput, deps: DecideDeps): Promise<Decision> {
  const candidates = scoreCandidates(input.artistName, await deps.searchArtists(input.artistName))
  const rules = decideByRules({ ...input, candidates })

  if (rules.kind === 'none') {
    return { outcome: 'none', candidate: null, note: 'Spotify has no artist with a name close to this.', byAi: false, considered: [], incomplete: [] }
  }
  if (rules.kind === 'accept') return { outcome: 'accept', candidate: rules.candidate, source: rules.source, note: rules.note }
  if (rules.kind === 'review') {
    return { outcome: 'unsure', candidate: rules.candidate, note: rules.note, byAi: false, considered: [rules.candidate.id] }
  }

  const releases = await gatherReleases(rules.candidates, deps.searchCatalogue, deps.lookup)
  const verdict = await deps.judge({
    artistName: input.artistName,
    events: input.events,
    candidates: rules.candidates.map(c => ({
      id: c.id,
      name: c.name,
      url: `https://open.spotify.com/artist/${c.id}`,
      releases: releases.get(c.id)!.releases,
      songs: releases.get(c.id)!.songs,
    })),
    // What MusicBrainz says about the act is not stored yet
    musicbrainz: null,
  })

  const note = `${sentence(rules.reasons.join(', '))}. ${verdict.reason}`.trim()
  const best = rules.candidates[0]!
  if (verdict.verdict === 'accept') {
    return { outcome: 'accept', candidate: rules.candidates.find(c => c.id === verdict.candidateId)!, source: 'ai', note }
  }
  const considered = rules.candidates.map(c => c.id)
  if (verdict.verdict === 'none') {
    const incomplete = considered.filter(id => releases.get(id)!.incomplete)
    return { outcome: 'none', candidate: best, note, byAi: true, considered, incomplete }
  }
  return { outcome: 'unsure', candidate: best, note, byAi: true, considered }
}
