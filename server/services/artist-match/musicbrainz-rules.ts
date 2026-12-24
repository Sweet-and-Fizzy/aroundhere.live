/**
 * Decides, from names alone, whether a MusicBrainz search result is our
 * artist. Uses the same name scoring as the Spotify rules. Pure: no lookups.
 */
import { nameConfidence } from './name-confidence'
import type { Candidate } from './rules'

export const SAME_NAME = 0.9 // only the same name scores this high
const NEAR_MISS = 0.5
const SAME_BUT_FOR_PUNCTUATION = 0.95

/**
 * Without case, accents, periods, commas and apostrophes: "B.B. King" and
 * "BB King" are both "bb king". Spaces and hyphens stay, since they tell
 * "Black Star" from "Blackstar" and "Them" from "The M".
 */
const withoutMarks = (name: string) =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.,'’‘`]/g, '').replace(/\s+/g, ' ').trim()

/**
 * How likely two names are the same artist, 0-1. The shared scoring, except
 * that names differing only in periods, commas and apostrophes count as the
 * same. MusicBrainz writes initials with dots ("R.E.M.", "A.C. Newman") where
 * venues mostly do not, and the shared scoring reads each dot as a word break.
 * A name with no letter in it is left to the shared scoring.
 */
export function musicBrainzNameConfidence(ourName: string, theirName: string): number {
  const scored = nameConfidence(ourName, theirName)
  const ours = withoutMarks(ourName)
  const same = /\p{L}/u.test(ours) && ours === withoutMarks(theirName)
  return same ? Math.max(scored, SAME_BUT_FOR_PUNCTUATION) : scored
}

export interface MusicBrainzDecision {
  status: 'AUTO_MATCHED' | 'NEEDS_REVIEW' | 'NO_MATCH'
  /** The best by name, if MusicBrainz returned anyone */
  candidate: Candidate | null
  note: string
}

/** `found` is in MusicBrainz's own order, which decides between candidates that score the same. */
export function decideMusicBrainzMatch(artistName: string, found: { id: string; name: string }[]): MusicBrainzDecision {
  const candidates: Candidate[] = found
    .map(a => ({ id: a.id, name: a.name, confidence: musicBrainzNameConfidence(artistName, a.name) }))
    .sort((a, b) => b.confidence - a.confidence)
  const best = candidates[0] ?? null

  if (!best || best.confidence < NEAR_MISS) {
    return { status: 'NO_MATCH', candidate: best, note: 'MusicBrainz has no artist with a name close to this.' }
  }
  if (best.confidence < SAME_NAME) {
    return { status: 'NEEDS_REVIEW', candidate: best, note: `Name is close but not the same: ${best.name}.` }
  }

  const sharing = candidates.filter(c => c.confidence >= SAME_NAME).length
  if (sharing > 1) {
    return { status: 'NEEDS_REVIEW', candidate: best, note: `${sharing} MusicBrainz artists share this name.` }
  }
  // "Mandy" is only M.A.N.D.Y. if nobody else comes close; with Mandy Moore also listed, a person decides
  const onlyAcrossPunctuation = nameConfidence(artistName, best.name) < SAME_NAME
  if (onlyAcrossPunctuation && candidates.some(c => c !== best && c.confidence >= NEAR_MISS)) {
    return {
      status: 'NEEDS_REVIEW',
      candidate: best,
      note: `Same name as ${best.name} apart from punctuation, but other MusicBrainz artists have names close to it.`,
    }
  }
  return { status: 'AUTO_MATCHED', candidate: best, note: 'Same name, and no other MusicBrainz artist shares it.' }
}
