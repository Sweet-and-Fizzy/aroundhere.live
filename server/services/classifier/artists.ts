// Artist names returned by the model, checked against the listing they came from

import type { EventType } from './types'

// Nobody goes to these to see a named person; names here are teachers and hosts
const TYPES_WITHOUT_ARTISTS: ReadonlySet<EventType> = new Set([
  'GAMES',
  'WORKSHOP',
  'FITNESS',
  'MARKET',
  'PRIVATE',
])

export function canHaveArtists(isMusic: boolean, eventType: EventType): boolean {
  return isMusic || !TYPES_WITHOUT_ARTISTS.has(eventType)
}

const PLACEHOLDER = /^(more )?(tba|tbd|special guests?)$/

// Lowercase words separated by single spaces, so "Weege’s" contains "weege" and
// "Kidjo" matches however the listing accents or punctuates it
function toWords(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Keep the names that really appear in the listing, in billing order. The model
 * can otherwise offer the act a tribute band covers, or an artist it knows.
 */
export function artistsInListing(
  names: unknown,
  listing: { title: string; description?: string | null }
): string[] {
  if (!Array.isArray(names)) return []

  const text = ` ${toWords(`${listing.title} \n ${listing.description ?? ''}`)} `
  const seen = new Set<string>()
  const artists: string[] = []

  for (const name of names) {
    if (typeof name !== 'string') continue
    const words = toWords(name)
    if (!words || seen.has(words) || PLACEHOLDER.test(words) || !text.includes(` ${words} `)) continue
    seen.add(words)
    artists.push(name.trim())
  }
  return artists
}
