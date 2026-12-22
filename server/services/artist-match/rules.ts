/**
 * Decides, from names alone, whether a Spotify match can be accepted, needs
 * the AI check, goes to a person, or is no match. Pure: no lookups here.
 */
import { nameConfidence, nameWordCount } from './name-confidence'

const SAME_NAME = 0.9 // only the same name scores this high
const NEAR_MISS = 0.5
const MAX_JUDGED = 4

export interface Candidate {
  id: string
  name: string
  confidence: number
}

/** What MusicBrainz knows, for an artist matched there. */
export interface MusicBrainzSide {
  status: string
  /** Set once the match was made or re-checked under the stricter rules */
  checkedAt: Date | null
  /** The Spotify artist MusicBrainz links to, if it links to one */
  spotifyId: string | null
}

export interface RulesInput {
  artistName: string
  /** Scored, best first */
  candidates: Candidate[]
  isTribute: boolean
  hasUpcomingShow: boolean
  musicbrainz: MusicBrainzSide | null
}

export type RulesDecision =
  | { kind: 'accept'; candidate: Candidate; source: 'name' | 'musicbrainz'; note: string }
  | { kind: 'judge'; candidates: Candidate[]; reasons: string[] }
  | { kind: 'review'; candidate: Candidate; note: string }
  | { kind: 'none' }

export function scoreCandidates(artistName: string, found: { id: string; name: string }[]): Candidate[] {
  return found
    .map(a => ({ id: a.id, name: a.name, confidence: nameConfidence(artistName, a.name) }))
    .sort((a, b) => b.confidence - a.confidence)
}

/** A MusicBrainz match we can lean on: checked by a person, or made under the stricter rules. */
function trusted(mb: MusicBrainzSide): boolean {
  return mb.status === 'VERIFIED' || (mb.status === 'AUTO_MATCHED' && mb.checkedAt !== null)
}

export function decideByRules({ artistName, candidates, isTribute, hasUpcomingShow, musicbrainz }: RulesInput): RulesDecision {
  const best = candidates[0]
  if (!best || best.confidence < NEAR_MISS) return { kind: 'none' }

  if (best.confidence < SAME_NAME) {
    // Worth the AI check only where it affects a playlist
    return hasUpcomingShow
      ? { kind: 'judge', candidates: [best], reasons: ['near-miss name'] }
      : { kind: 'review', candidate: best, note: 'Name is close but not the same.' }
  }

  const oneWord = nameWordCount(artistName) <= 1
  const sameName = candidates.filter(c => c.confidence >= SAME_NAME)
  const linked = musicbrainz && trusted(musicbrainz) ? musicbrainz.spotifyId : null

  // An old loose MusicBrainz match proves nothing, and one-word names collide on both services
  // The link may point at any of the candidates sharing the name, not only the first Spotify lists
  const linkedCandidate = sameName.find(c => c.id === linked)
  if (linkedCandidate && !oneWord) {
    return { kind: 'accept', candidate: linkedCandidate, source: 'musicbrainz', note: 'MusicBrainz links to this Spotify artist.' }
  }

  const reasons = [
    sameName.length > 1 && 'shared name',
    oneWord && 'one-word name',
    linked && !linkedCandidate && 'MusicBrainz lists a different Spotify artist',
    isTribute && 'tribute or cover act',
  ].filter((r): r is string => !!r)

  if (reasons.length === 0) {
    return { kind: 'accept', candidate: best, source: 'name', note: 'Same name, and no other Spotify artist shares it.' }
  }

  // Everyone with the name, plus the best of the rest
  const runnerUp = candidates.find(c => c.confidence < SAME_NAME && c.confidence >= NEAR_MISS)
  const judged = [...sameName, ...(runnerUp ? [runnerUp] : [])].slice(0, MAX_JUDGED)
  return { kind: 'judge', candidates: judged, reasons }
}
