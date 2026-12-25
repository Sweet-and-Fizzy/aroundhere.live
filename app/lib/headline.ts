// Builds the home page headline: a sentence describing the applied filters,
// whose parts the page renders as buttons. Pure; the page supplies the names.
import type { EventFilterState } from './eventFilters'

export type HeadlineSection = 'what' | 'when' | 'where' | 'search' | 'forYou' | 'myEvents'
export type HeadlineClears = 'what' | 'types' | 'genres' | 'when' | 'places' | 'search' | 'mine' | 'saved'

export interface HeadlinePart {
  text: string
  /** The control this part opens when pressed. */
  opens: HeadlineSection
  clearable: boolean
  /** What pressing the part's clear control resets. */
  clears?: HeadlineClears
  /** Accessible name for the button. */
  label: string
}

export interface Headline {
  mode: 'browse' | 'forYou' | 'search'
  /** Plain strings are fixed words; parts are buttons. */
  segments: Array<string | HeadlinePart>
  text: string
}

/** Look-ups for display names; each returns undefined for an id it does not know yet. */
export interface HeadlineNames {
  region: (slug: string) => string | undefined
  venue: (id: string) => string | undefined
  eventType: (type: string) => string | undefined
  genre: (slug: string) => string | undefined
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SECTION_NOUN: Record<HeadlineSection, string> = { what: 'what', when: 'dates', where: 'where', search: 'search', forYou: 'your filters', myEvents: 'saved events' }

// "Open Mic" becomes "open mic" mid-sentence; "DJ" and "R&B" keep their capitals
function midSentence(text: string): string {
  return text.replace(/(^|[\s-])([A-Z])(?=[a-z])/g, (_, before: string, letter: string) => before + letter.toLowerCase())
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// Up to two known names joined with "and"; otherwise undefined so the caller counts
function nameUpToTwo(ids: string[], lookup: (id: string) => string | undefined): string | undefined {
  if (ids.length === 0 || ids.length > 2) return undefined
  const found = ids.map(lookup)
  if (found.some(n => !n)) return undefined
  return (found as string[]).join(' and ')
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

function part(text: string, opens: HeadlineSection, clears?: HeadlineClears): HeadlinePart {
  return {
    text,
    opens,
    clearable: clears !== undefined,
    ...(clears ? { clears } : {}),
    label: `Change ${SECTION_NOUN[opens]}, currently ${text}`,
  }
}

function whatSegments(state: EventFilterState, names: HeadlineNames): Array<string | HeadlinePart> {
  const types = state.selectedEventTypes
  const everything = types.length === 0 || (types.includes('ALL_MUSIC') && types.includes('OTHER_EVENTS'))
  const musicOnly = types.length === 1 && (types[0] === 'ALL_MUSIC' || types[0] === 'MUSIC')
  const genres = state.selectedGenres

  const genreText = genres.length
    ? (nameUpToTwo(genres, names.genre)?.split(' and ').map((g, i) => (i ? midSentence(g) : g)).join(' and ')
      ?? count(genres.length, 'genre', 'genres'))
    : ''

  if (genres.length && (everything || musicOnly)) return [part(capitalise(genreText), 'what', 'what')]
  if (everything) return [part('Everything', 'what')]

  const typeNames = nameUpToTwo(types, names.eventType)
  const typeText = typeNames
    ? typeNames.split(' and ').map((t, i) => (i ? midSentence(t) : t)).join(' and ')
    : count(types.length, 'kind of event', 'kinds of event')

  if (!genres.length) return [part(typeText, 'what', 'what')]
  return [part(typeText, 'what', 'types'), ', ', part(midSentence(genreText), 'what', 'genres'), ',']
}

function whenText(state: EventFilterState): { lead: string, text: string } | null {
  switch (state.datePreset) {
    case 'today': return { lead: '', text: 'today' }
    case 'tomorrow': return { lead: '', text: 'tomorrow' }
    case 'weekend': return { lead: '', text: 'this weekend' }
    case 'week': return { lead: '', text: 'in the next 7 days' }
    case 'month': return { lead: '', text: 'in the next 30 days' }
    case 'custom': {
      const range = state.customDateRange
      if (!range?.start || !range?.end) return null
      const day = (d: { month: number, day: number }) => `${MONTHS[d.month - 1]} ${d.day}`
      return range.start.compare(range.end) === 0
        ? { lead: 'on ', text: day(range.start) }
        : { lead: 'from ', text: `${day(range.start)} to ${day(range.end)}` }
    }
    default: return null
  }
}

function whenSegments(state: EventFilterState, anyDay: boolean): Array<string | HeadlinePart> {
  const when = whenText(state)
  if (when) return [when.lead, part(when.text, 'when', 'when')]
  return anyDay ? ['on ', part('any day', 'when')] : []
}

function whereSegments(state: EventFilterState, names: HeadlineNames, mapNarrowed: boolean): Array<string | HeadlinePart> {
  const out: Array<string | HeadlinePart> = []
  const venues = state.selectedVenueIds
  const towns = state.selectedCities

  if (mapNarrowed) {
    out.push('in ', part('the map area', 'where', 'places'))
  } else if (venues.length) {
    out.push('at ', part(nameUpToTwo(venues, names.venue) ?? count(venues.length, 'venue', 'venues'), 'where', 'places'))
  } else if (towns.length) {
    out.push('in ', part(towns.length <= 2 ? towns.join(' and ') : count(towns.length, 'town', 'towns'), 'where', 'places'))
  }

  // A venue, a town or the map area already says where, more exactly than the area would
  if (out.length) return out
  const regions = state.selectedRegions
  const named = nameUpToTwo(regions, names.region)
  if (named) out.push('around ', part(named, 'where'))
  else if (regions.length) out.push('in ', part(count(regions.length, 'area', 'areas'), 'where'))
  else out.push('in ', part('every area', 'where'))
  return out
}

// Joins segments with single spaces, without one before punctuation or after a lead-in word
function finish(mode: Headline['mode'], groups: Array<Array<string | HeadlinePart>>): Headline {
  const segments: Array<string | HeadlinePart> = []
  let text = ''
  for (const group of groups) {
    if (!group.length) continue
    const first = group[0]!
    const tight = typeof first === 'string' && /^[,.]/.test(first)
    if (text && !tight) {
      segments.push(' ')
      text += ' '
    }
    for (const seg of group) {
      segments.push(seg)
      text += typeof seg === 'string' ? seg : seg.text
    }
  }
  return { mode, segments, text }
}

// "only from my artists and venues": the personal switches, which no other part shows
function mineSegments(state: EventFilterState): Array<string | HeadlinePart> {
  const kinds = [
    state.filterByFavoriteArtists && 'artists',
    state.filterByFavoriteVenues && 'venues',
    state.filterByFavoriteGenres && 'genres',
  ].filter((k): k is string => Boolean(k))
  if (!kinds.length) return []
  const list = kinds.length === 3 ? `${kinds[0]}, ${kinds[1]} and ${kinds[2]}` : kinds.join(' and ')
  return [', ', part(`only from my ${list}`, 'forYou', 'mine')]
}

// The saved-events choice, which no other part shows
const SAVED_WORDS: Record<string, string> = {
  all: 'only events I saved',
  interested: 'only events I\'m interested in',
  going: 'only events I\'m going to',
}

function savedSegments(state: EventFilterState): Array<string | HeadlinePart> {
  const words = state.myEvents ? SAVED_WORDS[state.myEvents] : undefined
  return words ? [', ', part(words, 'myEvents', 'saved')] : []
}

// A search long enough to push the sentence off the page is cut short
const LONGEST_SEARCH_SHOWN = 40

export interface HeadlineOptions {
  /** The map is narrowing the list to the venues in view. */
  mapNarrowed?: boolean
}

export function buildHeadline(state: EventFilterState, names: HeadlineNames, options: HeadlineOptions = {}): Headline {
  const mapNarrowed = options.mapNarrowed ?? false
  const query = state.searchQuery.trim()

  // Search takes over the list even while For you is on
  if (!query && state.recommended) {
    return finish('forYou', [['Picked for you'], whenSegments(state, true)])
  }

  if (query) {
    return finish('search', [
      ['Results for ', part(`“${query.length > LONGEST_SEARCH_SHOWN ? `${query.slice(0, LONGEST_SEARCH_SHOWN)}…` : query}”`, 'search', 'search')],
      whenSegments(state, false),
      whereSegments(state, names, mapNarrowed),
      mineSegments(state),
      savedSegments(state),
    ])
  }

  return finish('browse', [whatSegments(state, names), whenSegments(state, true), whereSegments(state, names, mapNarrowed), mineSegments(state), savedSegments(state)])
}
