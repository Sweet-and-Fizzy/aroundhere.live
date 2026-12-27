// Shared event filter logic for the home page filter panels. Pure functions only;
// the shared state lives in useEventFilters.
import { parseDate, type CalendarDate } from '@internationalized/date'
import type { EventFilters } from '../composables/useEvents'
import { MAP_AREA_KEYS, mapAreaQuery, readMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'

export interface CalendarDateRange {
  start: CalendarDate
  end: CalendarDate
}

export const EVENT_TYPE_GROUPS = {
  ALL_MUSIC: ['MUSIC', 'DJ', 'OPEN_MIC', 'KARAOKE'],
  OTHER_EVENTS: ['COMEDY', 'THEATER', 'TRIVIA', 'GAMES', 'PRIVATE', 'FILM', 'SPOKEN_WORD', 'DANCE', 'MARKET', 'WORKSHOP', 'PARTY', 'SPORTS', 'COMMUNITY', 'FOOD', 'DRAG', 'FITNESS', 'OTHER'],
}

export interface EventFilterState {
  searchQuery: string
  datePreset: string
  customDateRange: CalendarDateRange | null
  selectedRegions: string[]
  selectedCities: string[]
  selectedVenueIds: string[]
  // The part of the map the list is narrowed to. While there is one it is the
  // place: the areas and towns stay ticked for when it is cleared.
  mapArea: MapAreaFilter | null
  selectedGenres: string[]
  // [] means all events; ALL_MUSIC and OTHER_EVENTS stand for their whole group
  selectedEventTypes: string[]
  recommended: boolean
  filterByFavoriteArtists: boolean
  filterByFavoriteVenues: boolean
  filterByFavoriteGenres: boolean
}

export function defaultFilterState(): EventFilterState {
  return {
    searchQuery: '',
    datePreset: 'all',
    customDateRange: null,
    selectedRegions: [],
    selectedCities: [],
    selectedVenueIds: [],
    mapArea: null,
    selectedGenres: [],
    selectedEventTypes: [],
    recommended: false,
    filterByFavoriteArtists: false,
    filterByFavoriteVenues: false,
    filterByFavoriteGenres: false,
  }
}

// One set of names for the date presets, shared by every filter panel
export const DATE_PRESET_LABELS: Record<string, string> = {
  all: 'All Dates',
  today: 'Today',
  tomorrow: 'Tomorrow',
  weekend: 'This Weekend',
  week: 'Next 7 Days',
  month: 'Next 30 Days',
  custom: 'Custom Range',
}

// The redesigned When section's names, each saying what it does. The phone panel
// still uses the set above until it is rebuilt.
export const WHEN_LABELS: Record<string, string> = {
  all: 'All dates',
  today: 'Today',
  tomorrow: 'Tomorrow',
  weekend: 'This weekend',
  week: 'Next 7 days',
  month: 'Next 30 days',
  custom: 'Pick dates',
}

export function isDefaultEventTypes(selected: string[]): boolean {
  return selected.length === 0
}

// Format as YYYY-MM-DD from local date parts
export function formatDateParam(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getDateRange(preset: string, custom: CalendarDateRange | null, now = new Date()): { startDate: string, endDate?: string } {
  const startDate = new Date(now)
  startDate.setHours(0, 0, 0, 0)

  let endDate: Date | undefined

  switch (preset) {
    case 'today':
      endDate = new Date(startDate)
      break
    case 'tomorrow':
      startDate.setDate(startDate.getDate() + 1)
      endDate = new Date(startDate)
      break
    case 'weekend': {
      const dayOfWeek = now.getDay()
      // Friday through Sunday already counts as the weekend
      if (dayOfWeek !== 0 && dayOfWeek !== 5 && dayOfWeek !== 6) {
        startDate.setDate(now.getDate() + 5 - dayOfWeek)
      }
      const endDayOfWeek = startDate.getDay()
      endDate = new Date(startDate)
      endDate.setDate(startDate.getDate() + (endDayOfWeek === 0 ? 0 : 7 - endDayOfWeek))
      break
    }
    case 'week':
      endDate = new Date(startDate)
      endDate.setDate(startDate.getDate() + 7)
      break
    case 'month':
      endDate = new Date(startDate)
      endDate.setDate(startDate.getDate() + 30)
      break
    case 'custom':
      if (custom?.start && custom?.end) {
        return {
          startDate: formatDateParam(new Date(custom.start.year, custom.start.month - 1, custom.start.day)),
          endDate: formatDateParam(new Date(custom.end.year, custom.end.month - 1, custom.end.day)),
        }
      }
      break
  }

  return {
    startDate: formatDateParam(startDate),
    endDate: endDate ? formatDateParam(endDate) : undefined,
  }
}

export function eventTypesToApi(selected: string[]): Pick<EventFilters, 'eventTypes' | 'musicOnly' | 'nonMusicOnly'> {
  const allMusic = selected.includes('ALL_MUSIC')
  const otherEvents = selected.includes('OTHER_EVENTS')
  const specific = selected.filter(t => t !== 'ALL_MUSIC' && t !== 'OTHER_EVENTS')

  if (selected.length === 0 || (allMusic && otherEvents)) return { musicOnly: false }
  if (specific.length === 0) return allMusic ? { musicOnly: true } : { nonMusicOnly: true }

  // A group mixed with specific types has to be spelled out, since the API
  // ignores the music flags once eventTypes is set
  const eventTypes = [
    ...(allMusic ? EVENT_TYPE_GROUPS.ALL_MUSIC : []),
    ...(otherEvents ? EVENT_TYPE_GROUPS.OTHER_EVENTS : []),
    ...specific,
  ]
  return { eventTypes: [...new Set(eventTypes)], musicOnly: false }
}

export interface FavoritesForFilters {
  artists: { id: string }[]
  venues: { id: string }[]
  genres: string[]
}

// Picking a venue keeps the selected area. A venue from outside the selected areas
// or towns brings its own along, since those filters combine and would hide it.
export function withVenuePicked(
  state: EventFilterState,
  venue: { id: string, city?: string | null },
  cityRegions: Record<string, string>,
): EventFilterState {
  const next = {
    ...state,
    selectedVenueIds: state.selectedVenueIds.includes(venue.id) ? [...state.selectedVenueIds] : [...state.selectedVenueIds, venue.id],
  }
  if (!venue.city) return next
  const region = cityRegions[venue.city]
  if (state.selectedRegions.length > 0 && region && !state.selectedRegions.includes(region)) {
    next.selectedRegions = [...state.selectedRegions, region]
  }
  if (state.selectedCities.length > 0 && !state.selectedCities.includes(venue.city)) {
    next.selectedCities = [...state.selectedCities, venue.city]
  }
  return next
}

// Picking a town from the search keeps the selected area. A town from outside the
// selected areas brings its own along, since areas and towns combine and would hide it.
export function withTownPicked(state: EventFilterState, city: string, cityRegions: Record<string, string>): EventFilterState {
  if (state.selectedCities.includes(city)) return state
  const next = { ...state, selectedCities: [...state.selectedCities, city] }
  const region = cityRegions[city]
  if (state.selectedRegions.length > 0 && region && !state.selectedRegions.includes(region)) {
    next.selectedRegions = [...state.selectedRegions, region]
  }
  return next
}

/** Areas and towns that came along with a pick from the search, not ticked by the person. */
export interface BroughtAlong {
  regions: string[]
  cities: string[]
}

/**
 * What a pick brought along, added to what earlier picks did: every area and
 * town the pick added other than the town picked itself. A town picked by name
 * is the person's from then on, even one an earlier pick had brought.
 */
export function alongWith(before: EventFilterState, after: EventFilterState, already: BroughtAlong, pickedTown?: string): BroughtAlong {
  const added = (was: string[], now: string[]) => now.filter(item => !was.includes(item) && item !== pickedTown)
  return {
    regions: [...new Set([...already.regions, ...added(before.selectedRegions, after.selectedRegions)])],
    cities: [...new Set([...already.cities, ...added(before.selectedCities, after.selectedCities)])].filter(city => city !== pickedTown),
  }
}

/**
 * The record of what came along, kept to what is still chosen. An area or
 * town that has been removed is forgotten, so choosing it again later (by
 * name, by a tick, or as the home area) makes it the person's own.
 */
export function stillAlong(brought: BroughtAlong, state: EventFilterState): BroughtAlong {
  const regions = brought.regions.filter(region => state.selectedRegions.includes(region))
  const cities = brought.cities.filter(city => state.selectedCities.includes(city))
  return regions.length === brought.regions.length && cities.length === brought.cities.length ? brought : { regions, cities }
}

/** Where towns and venues are, for working out what a removal leaves unneeded. */
export interface PlaceLookup {
  cityRegions: Record<string, string>
  venueCity: (venueId: string) => string | null | undefined
}

// An area that came along goes when no chosen town or venue is in it any more
function withoutUnneededArea(state: EventFilterState, region: string | undefined, places: PlaceLookup, brought: BroughtAlong): EventFilterState {
  if (!region || !brought.regions.includes(region) || !state.selectedRegions.includes(region)) return state
  const inRegion = (city: string | null | undefined) => !!city && places.cityRegions[city] === region
  const needed = state.selectedCities.some(inRegion) || state.selectedVenueIds.some(id => inRegion(places.venueCity(id)))
  return needed ? state : { ...state, selectedRegions: state.selectedRegions.filter(r => r !== region) }
}

/**
 * Taking a town back. An area that only came along with a pick goes with it
 * when nothing else chosen is in that area, so picking a town and removing it
 * ends where it started. An area the person ticked stays.
 */
export function withTownRemoved(state: EventFilterState, city: string, places: PlaceLookup, brought: BroughtAlong): EventFilterState {
  const next = { ...state, selectedCities: state.selectedCities.filter(c => c !== city) }
  return withoutUnneededArea(next, places.cityRegions[city], places, brought)
}

/** Taking a venue back, with the town and area that only came along with it. */
export function withVenueRemoved(state: EventFilterState, venueId: string, places: PlaceLookup, brought: BroughtAlong): EventFilterState {
  const next = { ...state, selectedVenueIds: state.selectedVenueIds.filter(id => id !== venueId) }
  const city = places.venueCity(venueId)
  if (!city) return next
  const townStillNeeded = next.selectedVenueIds.some(id => places.venueCity(id) === city)
  if (brought.cities.includes(city) && next.selectedCities.includes(city) && !townStillNeeded) {
    return withTownRemoved(next, city, places, brought)
  }
  return withoutUnneededArea(next, places.cityRegions[city], places, brought)
}

// Changing the home area resets where the list looks: that area alone, no towns,
// venues or map narrowing. Dates, kinds, genres, the search and the personal
// filters stay. With `leaveMap` (a reset nobody asked for) the area changes
// under a map narrowing, which stays as it is.
export function withLocationReset(state: EventFilterState, slug: string, leaveMap = false): EventFilterState {
  const mapArea = leaveMap ? state.mapArea : null
  const already = state.selectedRegions.length === 1 && state.selectedRegions[0] === slug &&
    state.selectedCities.length === 0 && state.selectedVenueIds.length === 0 && state.mapArea === mapArea
  return already ? state : { ...state, selectedRegions: [slug], selectedCities: [], selectedVenueIds: [], mapArea }
}

// Areas named by a link or by saved filters are only as good as the list this
// visitor was given: one it lacks is misspelt, gone, or hidden from them. The
// listed ones stay. When none is listed, the towns that came with them go too,
// which leaves no place named (the home area is then the default again) unless
// a venue is named. With `keepTowns` the towns stay: the person has been
// picking places, so they may be theirs.
export function withListedRegions(state: EventFilterState, listed: string[], keepTowns = false): EventFilterState {
  const kept = state.selectedRegions.filter(slug => listed.includes(slug))
  if (kept.length === state.selectedRegions.length) return state
  if (kept.length > 0 || keepTowns) return { ...state, selectedRegions: kept }
  return { ...state, selectedRegions: [], selectedCities: [] }
}

export function namesPlace(state: EventFilterState): boolean {
  return state.selectedRegions.length > 0 || state.selectedCities.length > 0 || state.selectedVenueIds.length > 0
}

// Venues named by a link or by saved filters are only as good as the venue list
// this visitor was given: one it lacks would match nothing and empty the list,
// so those are dropped.
export function withVenuesChecked(state: EventFilterState, known: string[]): EventFilterState {
  const kept = state.selectedVenueIds.filter(id => known.includes(id))
  return kept.length === state.selectedVenueIds.length ? state : { ...state, selectedVenueIds: kept }
}

export interface ApiFilterContext {
  // The venues inside the map area, worked out from the venue list; null with
  // no map area, or before the venue list is known
  mapVenueIds: string[] | null
  // Venues with no coordinates, which no map area can hold
  unmappedVenueIds?: string[]
  favorites: FavoritesForFilters
  // Signed in with the favorites loaded. Until then the "only from my" switches
  // are not applied, so a slow load or a signed-out visitor never sees an empty list.
  favoritesReady?: boolean
}

export type MapEmptyReason = 'empty-map' | 'venues-outside' | 'venues-unmapped'

/**
 * Why a map narrowing leaves nothing to list: this part of the map has no
 * venues, none of the ticked venues is in it, or the ticked venues have no
 * place on a map at all. Null when it is not the map emptying the list, and
 * while the venues inside it are not known.
 */
export function mapEmptyReason(state: EventFilterState, mapVenueIds: string[] | null, unmappedVenueIds: string[] = []): MapEmptyReason | null {
  if (!state.mapArea || mapVenueIds === null) return null
  if (mapVenueIds.length === 0) return 'empty-map'
  const ticked = state.selectedVenueIds
  if (ticked.length === 0 || ticked.some(id => mapVenueIds.includes(id))) return null
  return ticked.every(id => unmappedVenueIds.includes(id)) ? 'venues-unmapped' : 'venues-outside'
}

/** What the page says for each reason, with the way out. */
export const MAP_EMPTY_MESSAGES = {
  'empty-map': 'No venues in this part of the map. Move the map, or clear it.',
  'venues-outside': 'None of the venues you picked are in this part of the map. Move the map, or clear it.',
  'venues-unmapped': 'The venues you picked cannot be shown on the map. Clear the map to list them.',
} as const

/**
 * The venues the location tree shows: those with events under the filters and,
 * while the map narrows the list, only the map's.
 */
export function treeVenues<V extends { id: string }>(venues: V[], venueCounts: Record<string, number>, mapVenueIds: string[] | null): V[] {
  return venues.filter(v => (venueCounts[v.id] || 0) > 0 && (mapVenueIds === null || mapVenueIds.includes(v.id)))
}

export function toApiFilters(state: EventFilterState, ctx: ApiFilterContext): EventFilters {
  const { startDate, endDate } = getDateRange(state.datePreset, state.customDateRange)
  const { favorites } = ctx

  // While the map narrows the list it is the place: the map area itself is
  // asked for and the ticked areas and towns are not, though they stay ticked
  // for when it is cleared. Ticked venues go too; the server keeps the ones
  // inside the area.
  const mapNarrows = state.mapArea !== null

  return {
    startDate,
    endDate,
    regions: !mapNarrows && state.selectedRegions.length > 0 ? [...state.selectedRegions] : undefined,
    cities: !mapNarrows && state.selectedCities.length > 0 ? [...state.selectedCities] : undefined,
    venueIds: state.selectedVenueIds.length > 0 ? [...state.selectedVenueIds] : undefined,
    ...mapAreaQuery(state.mapArea),
    mapNarrows: mapNarrows ? true : undefined,
    // A map narrowing left with no venues lists nothing, with no request
    nowhere: mapEmptyReason(state, ctx.mapVenueIds, ctx.unmappedVenueIds) ? true : undefined,
    q: state.searchQuery.trim() || undefined,
    genres: state.selectedGenres.length > 0 ? [...state.selectedGenres] : undefined,
    ...eventTypesToApi(state.selectedEventTypes),
    favoriteArtistIds: state.filterByFavoriteArtists && favorites.artists.length > 0 ? favorites.artists.map(a => a.id) : undefined,
    favoriteVenueIds: state.filterByFavoriteVenues && favorites.venues.length > 0 ? favorites.venues.map(v => v.id) : undefined,
    favoriteGenres: state.filterByFavoriteGenres && favorites.genres.length > 0 ? [...favorites.genres] : undefined,
    // Tells the server a switch is on even when nothing of that kind is picked,
    // so the list is empty instead of unfiltered
    favoritesOnly: ctx.favoritesReady && (state.filterByFavoriteArtists || state.filterByFavoriteVenues || state.filterByFavoriteGenres) ? true : undefined,
    myEvents: state.recommended ? 'recommended' : undefined,
  }
}

const VALID_EVENT_TYPES = new Set(['ALL_MUSIC', 'OTHER_EVENTS', ...EVENT_TYPE_GROUPS.ALL_MUSIC, ...EVENT_TYPE_GROUPS.OTHER_EVENTS])
const VALID_DATE_PRESETS = ['today', 'tomorrow', 'weekend', 'week', 'month', 'all', 'custom']

// Saved events have their own page. An old link that filtered the home page to
// them (myEvents=interested, going or all) goes there; myEvents=recommended is
// For you and stays.
const SAVED_EVENTS_SHOWN: Record<string, string> = { interested: '?show=interested', going: '?show=going', all: '' }

export function savedEventsAddress(query: Record<string, unknown>): string | null {
  const choice = queryString(query.myEvents) ?? ''
  // An own key only, so constructor, toString and the like stay on the home page
  return Object.hasOwn(SAVED_EVENTS_SHOWN, choice) ? `/account/saved${SAVED_EVENTS_SHOWN[choice]}` : null
}

// Every query key the parser reads, including legacy ones
export const FILTER_QUERY_KEYS = [
  'q', 'regions', 'cities', 'venues', 'venueIds', 'genres', 'types', 'eventTypes',
  'date', 'dateStart', 'dateEnd', 'myEvents', 'recommended', ...MAP_AREA_KEYS,
]

// The map area an address or the saved filters carry. Anything malformed is
// no map area here: the page then opens on the other places named, or the
// home area, and never asks the server with a value it would refuse.
function storedMapArea(source: Record<string, unknown>): MapAreaFilter | null {
  const first = (value: unknown) => (Array.isArray(value) && value.length === 1 ? value[0] : value)
  const query: Record<string, unknown> = {}
  for (const key of MAP_AREA_KEYS) {
    if (source[key] !== undefined) query[key] = first(source[key])
  }
  return readMapArea(query).area
}

function queryString(value: unknown): string | undefined {
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' && first !== '' ? first : undefined
}

function queryList(value: unknown): string[] | undefined {
  return queryString(value)?.split(',').filter(Boolean)
}

// Older saves stored selections as { label, value } objects
function plainList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map(item => (item && typeof item === 'object' && 'value' in item ? (item as { value: unknown }).value : item))
    .filter((item): item is string => typeof item === 'string')
}

function validEventTypes(types: string[]): string[] {
  // ALL_EVENTS was the sidebar's name for no selection
  return types.filter(t => VALID_EVENT_TYPES.has(t))
}

function parseDay(value: unknown): CalendarDate | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  try {
    return parseDate(value)
  } catch {
    return null
  }
}

function parseRange(start: unknown, end: unknown): CalendarDateRange | null {
  const startDay = parseDay(start)
  const endDay = parseDay(end)
  return startDay && endDay ? { start: startDay, end: endDay } : null
}

export function parseFiltersFromQuery(query: Record<string, unknown>): { filters: Partial<EventFilterState>, venueSlugs: string[] } | null {
  if (!FILTER_QUERY_KEYS.some(key => queryString(query[key]) !== undefined)) return null

  const filters: Partial<EventFilterState> = {}
  const q = queryString(query.q)
  if (q) filters.searchQuery = q
  const regions = queryList(query.regions)
  if (regions) filters.selectedRegions = regions
  const cities = queryList(query.cities)
  if (cities) filters.selectedCities = cities
  const venueIds = queryList(query.venueIds)
  if (venueIds) filters.selectedVenueIds = venueIds
  const mapArea = storedMapArea(query)
  if (mapArea) filters.mapArea = mapArea
  const genres = queryList(query.genres)
  if (genres) filters.selectedGenres = genres
  const types = queryList(query.types) ?? queryList(query.eventTypes)
  if (types) filters.selectedEventTypes = validEventTypes(types)

  const range = parseRange(queryString(query.dateStart), queryString(query.dateEnd))
  const date = queryString(query.date)
  if (range) {
    filters.datePreset = 'custom'
    filters.customDateRange = range
  } else if (date) {
    filters.datePreset = VALID_DATE_PRESETS.includes(date) && date !== 'custom' ? date : 'all'
  }

  // myEvents=recommended is the old spelling of recommended=true
  if (queryString(query.myEvents) === 'recommended' || queryString(query.recommended) === 'true') {
    filters.recommended = true
  }

  return { filters, venueSlugs: queryList(query.venues) ?? [] }
}

export function parseStoredFilters(raw: string | null): Partial<EventFilterState> | null {
  if (!raw) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const saved = data as Record<string, unknown>

  let eventTypes = plainList(saved.selectedEventTypes)
  // Old saves spelled out the full music list instead of ALL_MUSIC
  if (EVENT_TYPE_GROUPS.ALL_MUSIC.every(t => eventTypes.includes(t)) && eventTypes.every(t => EVENT_TYPE_GROUPS.ALL_MUSIC.includes(t))) {
    eventTypes = ['ALL_MUSIC']
  }

  const range = saved.customDateRangeData && typeof saved.customDateRangeData === 'object'
    ? parseRange((saved.customDateRangeData as Record<string, unknown>).startDate, (saved.customDateRangeData as Record<string, unknown>).endDate)
    : null
  const datePreset = typeof saved.datePreset === 'string' && VALID_DATE_PRESETS.includes(saved.datePreset) ? saved.datePreset : 'all'

  return {
    searchQuery: typeof saved.searchQuery === 'string' ? saved.searchQuery : '',
    datePreset: datePreset === 'custom' && !range ? 'all' : datePreset,
    customDateRange: range,
    selectedRegions: plainList(saved.selectedRegions),
    selectedCities: plainList(saved.selectedCities),
    selectedVenueIds: plainList(saved.selectedVenueIds),
    mapArea: saved.mapArea && typeof saved.mapArea === 'object' ? storedMapArea(saved.mapArea as Record<string, unknown>) : null,
    selectedGenres: plainList(saved.selectedGenres),
    selectedEventTypes: validEventTypes(eventTypes),
    recommended: saved.recommended === true,
    filterByFavoriteArtists: saved.filterByFavoriteArtists === true,
    filterByFavoriteVenues: saved.filterByFavoriteVenues === true,
    filterByFavoriteGenres: saved.filterByFavoriteGenres === true,
  }
}

export function serializeFilters(state: EventFilterState): string {
  const range = state.customDateRange
  return JSON.stringify({
    datePreset: state.datePreset,
    customDateRangeData: range ? { startDate: range.start.toString(), endDate: range.end.toString() } : null,
    selectedRegions: state.selectedRegions,
    selectedCities: state.selectedCities,
    selectedVenueIds: state.selectedVenueIds,
    // As the address spells it: { mapBounds } or { mapNear }
    mapArea: state.mapArea ? mapAreaQuery(state.mapArea) : null,
    selectedGenres: state.selectedGenres,
    selectedEventTypes: state.selectedEventTypes,
    searchQuery: state.searchQuery,
    recommended: state.recommended,
    filterByFavoriteArtists: state.filterByFavoriteArtists,
    filterByFavoriteVenues: state.filterByFavoriteVenues,
    filterByFavoriteGenres: state.filterByFavoriteGenres,
  })
}

export function filtersToQuery(state: EventFilterState, venues: { id: string, slug: string }[]): Record<string, string> {
  const query: Record<string, string> = {}
  if (state.searchQuery) query.q = state.searchQuery
  if (state.selectedRegions.length > 0) query.regions = state.selectedRegions.join(',')
  if (state.selectedCities.length > 0) query.cities = state.selectedCities.join(',')
  const slugs = state.selectedVenueIds
    .map(id => venues.find(v => v.id === id)?.slug)
    .filter((slug): slug is string => !!slug)
  if (slugs.length > 0) query.venues = slugs.join(',')
  Object.assign(query, mapAreaQuery(state.mapArea))
  if (state.selectedGenres.length > 0) query.genres = state.selectedGenres.join(',')
  if (state.selectedEventTypes.length > 0) query.types = state.selectedEventTypes.join(',')
  if (state.datePreset === 'custom' && state.customDateRange) {
    query.dateStart = state.customDateRange.start.toString()
    query.dateEnd = state.customDateRange.end.toString()
  } else if (state.datePreset !== 'all' && state.datePreset !== 'custom') {
    query.date = state.datePreset
  }
  if (state.recommended) query.recommended = 'true'
  return query
}

// The query for a link to hand to someone else: only filters that mean the same for
// anyone. For you and the "only from my" switches depend on the account.
export function shareableQuery(state: EventFilterState, venues: { id: string, slug: string }[]): { query: Record<string, string>, leftOutPersonal: boolean } {
  const query = filtersToQuery({ ...state, recommended: false }, venues)
  const leftOutPersonal = state.recommended ||
    state.filterByFavoriteArtists || state.filterByFavoriteVenues || state.filterByFavoriteGenres
  return { query, leftOutPersonal }
}

// Replace the filter params in a search string, keeping anything else (utm_* and the like)
export function mergeFilterQuery(search: string, filterQuery: Record<string, string>): string {
  const params = new URLSearchParams(search)
  for (const key of FILTER_QUERY_KEYS) params.delete(key)
  for (const [key, value] of Object.entries(filterQuery)) params.set(key, value)
  return params.toString()
}
