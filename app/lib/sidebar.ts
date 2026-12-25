// Logic for the desktop filter sidebar: which sections are open, the answer each
// folded header shows, and the pieces of the Where and For you sections. Pure;
// the open-section state lives in useSidebarSections.
import { areaChoices, areaLabel, HOLDING_AREA_SLUG, type Area } from './area'
import { WHEN_LABELS, type EventFilterState } from './eventFilters'
import type { HeadlineNames } from './headline'
import type { MapAreaFilter } from '~~/shared/utils/mapArea'

// In the order the sidebar shows them
export const SIDEBAR_SECTIONS = ['when', 'where', 'what', 'forYou', 'myEvents'] as const
export type SidebarSection = typeof SIDEBAR_SECTIONS[number]

export const OPEN_SECTIONS_KEY = 'sidebarSections'
// Before several sections could be open, one key held the single open section
const LEGACY_SECTION_KEY = 'eventFiltersSection'
const LEGACY_TAB_KEY = 'sidebarActiveTab'
const LEGACY_SECTIONS: Record<string, SidebarSection> = {
  date: 'when',
  location: 'where',
  type: 'what',
  genre: 'what',
  forYou: 'forYou',
  myEvents: 'myEvents',
}

interface SectionStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function inOrder(open: readonly string[]): SidebarSection[] {
  return SIDEBAR_SECTIONS.filter(section => open.includes(section))
}

export function parseOpenSections(raw: string | null): SidebarSection[] | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? inOrder(value.filter((v): v is string => typeof v === 'string')) : null
  } catch {
    return null
  }
}

export function toggledSection(open: readonly SidebarSection[], section: SidebarSection): SidebarSection[] {
  return open.includes(section) ? open.filter(s => s !== section) : inOrder([...open, section])
}

export function withSectionOpen(open: readonly SidebarSection[], section: SidebarSection): SidebarSection[] {
  return inOrder([...open, section])
}

/**
 * The open sections saved on this device. The first time, the old single open
 * section becomes that section open and the stored chat tab is dropped; having
 * the new key at all means that has been done.
 */
export function restoreOpenSections(storage: SectionStorage): SidebarSection[] {
  const saved = storage.getItem(OPEN_SECTIONS_KEY)
  if (saved !== null) return parseOpenSections(saved) ?? []

  const legacy = LEGACY_SECTIONS[storage.getItem(LEGACY_SECTION_KEY) ?? '']
  const open = legacy ? [legacy] : []
  storage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(open))
  storage.removeItem(LEGACY_SECTION_KEY)
  storage.removeItem(LEGACY_TAB_KEY)
  return open
}

/** What a section header shows. `set` is false for the answer nothing chosen gives. */
export interface SectionSummary {
  text: string
  set: boolean
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

export function whenSummary(state: EventFilterState): SectionSummary {
  const nothing = { text: WHEN_LABELS.all!, set: false }
  if (state.datePreset === 'all') return nothing
  if (state.datePreset === 'custom') {
    const range = state.customDateRange
    if (!range?.start || !range?.end) return nothing
    const day = (d: { month: number, day: number }) => `${MONTHS[d.month - 1]} ${d.day}`
    const text = range.start.compare(range.end) === 0 ? day(range.start) : `${day(range.start)} to ${day(range.end)}`
    return { text, set: true }
  }
  const label = WHEN_LABELS[state.datePreset]
  return label ? { text: label, set: true } : nothing
}

/**
 * The area the list is showing when the filters name no place: the one supplied
 * with the request (useArea's areaSlug) while it needs one. It is not in the
 * filters, so the Where section shows it from this.
 */
export function defaultAreaShown(needsArea: boolean, areaSlug: string | null): string | null {
  return needsArea && areaSlug ? areaSlug : null
}

/**
 * The areas chosen after one is ticked or unticked. A default area being shown
 * (not yet in the filters) comes along when another is added to it, so the list
 * keeps what the person was looking at; only if their list has it.
 */
export function areasWithTick(selected: string[], slug: string, shownArea: string | null, listed: string[]): string[] {
  if (selected.includes(slug)) return selected.filter(s => s !== slug)
  const keep = selected.length === 0 && shownArea && shownArea !== slug && listed.includes(shownArea) ? [shownArea] : []
  return [...keep, ...selected, slug]
}

/** `shownArea` is the default area being listed while the filters name no place (defaultAreaShown). */
export function whereSummary(state: EventFilterState, names: HeadlineNames, mapNarrowed: boolean, shownArea: string | null = null): SectionSummary {
  if (mapNarrowed) return { text: 'Map area', set: true }

  const regions = state.selectedRegions
  const towns = state.selectedCities
  const venues = state.selectedVenueIds

  const regionName = regions.length === 1 ? names.region(regions[0]!) : undefined
  const area = regions.length === 0 ? '' : regionName ? areaLabel(regionName) : count(regions.length, 'area', 'areas')

  let places = ''
  if (towns.length + venues.length === 1) {
    places = towns[0] ?? names.venue(venues[0]!) ?? count(1, 'venue', 'venues')
  } else if (towns.length + venues.length > 1) {
    places = [
      towns.length ? count(towns.length, 'town', 'towns') : '',
      venues.length ? count(venues.length, 'venue', 'venues') : '',
    ].filter(Boolean).join(', ')
  }

  // Areas, towns and venues combine, so with places chosen only those are listed.
  // One area still reads as where they are; a count of areas would overstate it.
  const text = [places && regions.length > 1 ? '' : area, places].filter(Boolean).join(' · ')
  if (text) return { text, set: true }
  if (!shownArea) return { text: 'Every area', set: false }
  const shownName = names.region(shownArea)
  return { text: shownName ? areaLabel(shownName) : count(1, 'area', 'areas'), set: false }
}

// The two groups read better here without "All"
export const GROUP_NAMES: Record<string, string> = { ALL_MUSIC: 'Music', OTHER_EVENTS: 'Other events' }

// Up to two by name; more, or any without a name yet, as a count
function namedOrCounted(ids: string[], lookup: (id: string) => string | undefined, one: string, many: string): string {
  if (ids.length === 0) return ''
  const found = ids.map(lookup)
  if (ids.length > 2 || found.some(n => !n)) return count(ids.length, one, many)
  return found.join(', ')
}

export function whatSummary(state: EventFilterState, names: HeadlineNames): SectionSummary {
  const types = state.selectedEventTypes
  const everything = types.length === 0 || (types.includes('ALL_MUSIC') && types.includes('OTHER_EVENTS'))
  const kinds = everything ? '' : namedOrCounted(types, t => GROUP_NAMES[t] ?? names.eventType(t), 'kind', 'kinds')
  const genres = namedOrCounted(state.selectedGenres, names.genre, 'genre', 'genres')
  const text = [kinds, genres].filter(Boolean).join(' · ')
  return text ? { text, set: true } : { text: 'All events', set: false }
}

export function forYouSummary(state: EventFilterState): SectionSummary {
  const on = [
    state.recommended && 'What I like',
    state.filterByFavoriteArtists && 'My artists',
    state.filterByFavoriteVenues && 'My venues',
    state.filterByFavoriteGenres && 'My genres',
  ].filter((name): name is string => Boolean(name))
  if (on.length === 0) return { text: 'Off', set: false }
  return { text: on.length === 1 ? on[0]! : `${on.length} on`, set: true }
}

export type FavoriteKind = 'artists' | 'venues' | 'genres'

export interface ForYouSwitch {
  kind: FavoriteKind
  label: string
  on: boolean
  /** How many of that kind the person has picked. */
  count: number
  /** Nothing of that kind picked, so the switch would match nothing. */
  empty: boolean
}

/** The "only from my" switches. All three always show; `loaded` is false until the favourites have arrived. */
export function forYouSwitches(state: EventFilterState, counts: Record<FavoriteKind, number>, loaded: boolean): ForYouSwitch[] {
  const row = (kind: FavoriteKind, label: string, on: boolean): ForYouSwitch =>
    ({ kind, label, on, count: counts[kind], empty: loaded && counts[kind] === 0 })
  return [
    row('artists', 'Artists', state.filterByFavoriteArtists),
    row('venues', 'Venues', state.filterByFavoriteVenues),
    row('genres', 'Genres', state.filterByFavoriteGenres),
  ]
}

export interface OtherArea {
  slug: string
  label: string
  selected: boolean
}

/**
 * "Other areas": every area this visitor was given that the tree is not showing,
 * never the holding area. One that is selected but has nothing on is listed
 * ticked, so it can still be unticked.
 */
export function otherAreas(areas: Area[], inTree: string[], selected: string[]): OtherArea[] {
  return areaChoices(areas)
    .filter(area => !inTree.includes(area.slug))
    .map(area => ({ slug: area.slug, label: areaLabel(area.name), selected: selected.includes(area.slug) }))
}

/**
 * The area each town is in, worked out from the venue list. The counts the page
 * loads only name the towns the current filters leave showing, so they cannot
 * say where a town found by searching is.
 */
export function townAreas(venues: Array<{ city?: string | null, regionId?: string | null }>, areas: Area[]): Record<string, string> {
  const slugs = new Map(areas.map(area => [area.id, area.slug]))
  const towns: Record<string, string> = {}
  for (const venue of venues) {
    const slug = venue.regionId ? slugs.get(venue.regionId) : undefined
    if (venue.city && slug && !towns[venue.city]) towns[venue.city] = slug
  }
  return towns
}

/**
 * The area a town is grouped under in the tree. The counts name only the towns
 * their own filters leave in; the venue list knows the rest. Only a town in no
 * area this visitor has falls to the holding area.
 */
export function areaOfTown(city: string, counted: Record<string, string>, known: Record<string, string>): string {
  return counted[city] ?? known[city] ?? HOLDING_AREA_SLUG
}

/** aria-checked for an area or town tick: mixed when only part of it is chosen. */
export function tickState(full: boolean, partial: boolean): 'true' | 'false' | 'mixed' {
  if (full) return 'true'
  return partial ? 'mixed' : 'false'
}

const MAX_TOWNS = 5
const MAX_VENUES = 10

/** Towns and venues whose name contains the search text. */
export function searchPlaces<V extends { name: string, city?: string | null }>(query: string, venues: V[]): { towns: string[], venues: V[] } {
  const q = query.trim().toLowerCase()
  if (!q) return { towns: [], venues: [] }
  const towns = [...new Set(venues.map(v => v.city).filter((city): city is string => !!city && city.toLowerCase().includes(q)))]
    .sort((a, b) => a.localeCompare(b))
  return {
    towns: towns.slice(0, MAX_TOWNS),
    venues: venues.filter(v => v.name.toLowerCase().includes(q)).slice(0, MAX_VENUES),
  }
}

/**
 * Whether the count under a map no longer describes what the map shows. The
 * list is narrowed to what the map showed when the person last moved it; a
 * map that has since changed size or turned, or that opened on a narrowing
 * made elsewhere (another panel, a link), can have other venues in view. A
 * radius is drawn as its circle, so its count is true whatever the map shows.
 */
export function mapLineIsStale(narrowing: MapAreaFilter | null, listed: string[] | null, inView: string[] | null): boolean {
  if (!narrowing || narrowing.kind === 'near' || !listed || !inView) return false
  return listed.length !== inView.length || listed.some(id => !inView.includes(id))
}

/**
 * The line under a map. `stale` (mapLineIsStale): the count is still what is
 * listed, but no longer what the map shows.
 */
export function mapCountNote(narrowedTo: number | null, stale: boolean): string {
  if (narrowedTo === null) return 'Move or zoom the map to narrow the list'
  const venues = count(narrowedTo, 'venue', 'venues')
  return stale ? `${venues} listed. Move the map to list what it shows now.` : `${venues} in the map area`
}

/**
 * The search result the arrow keys move to; -1 is none. Goes round at the ends.
 */
export function movedHighlight(current: number, count: number, key: 'ArrowDown' | 'ArrowUp'): number {
  if (count <= 0) return -1
  if (key === 'ArrowDown') return current < 0 || current >= count - 1 ? 0 : current + 1
  return current <= 0 ? count - 1 : current - 1
}

/**
 * Where Tab goes to keep focus inside a panel of `count` controls, from the one
 * at `index` (-1 when focus is outside it). Null leaves the move to the browser.
 */
export function wrappedFocus(count: number, index: number, backwards: boolean): number | null {
  if (count <= 0) return null
  if (index < 0) return backwards ? count - 1 : 0
  if (backwards) return index === 0 ? count - 1 : null
  return index === count - 1 ? 0 : null
}
