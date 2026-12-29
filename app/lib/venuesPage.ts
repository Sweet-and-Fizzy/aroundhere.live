import { areaLabel, type MapBounds, HOLDING_AREA_SLUG } from './area'
import { inMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'
// The venues page: which venues it lists, in what order, and the sentence that
// says so. Kept apart from the page so it can be tested without mounting it.

export interface VenueListing {
  id: string
  name: string
  slug: string
  city?: string | null
  venueType: string
  latitude?: number | null
  longitude?: number | null
  region?: { slug: string, name: string, timezone?: string | null } | null
  _count?: { events: number }
  // The next listed event, if any
  events?: Array<{ title: string, startsAt: string | Date }>
}

export interface VenueFilters {
  towns: string[]
  kinds: string[]
  upcomingOnly: boolean
  mineOnly: boolean
}

export const DEFAULT_VENUE_FILTERS: VenueFilters = { towns: [], kinds: [], upcomingOnly: true, mineOnly: false }

// In the order the filter lists them, which is also the order the sentence names them
export const VENUE_KINDS: ReadonlyArray<{ value: string, label: string, one: string, plural: string }> = [
  { value: 'BAR', label: 'Bar', one: 'bar', plural: 'bars' },
  { value: 'BREWERY', label: 'Brewery', one: 'brewery', plural: 'breweries' },
  { value: 'CAFE', label: 'Café', one: 'café', plural: 'cafés' },
  { value: 'CLUB', label: 'Club', one: 'club', plural: 'clubs' },
  { value: 'CONCERT_HALL', label: 'Concert hall', one: 'concert hall', plural: 'concert halls' },
  { value: 'HOUSE_SHOW', label: 'House show', one: 'house show', plural: 'house shows' },
  { value: 'OUTDOOR', label: 'Outdoor', one: 'outdoor venue', plural: 'outdoor venues' },
  { value: 'RESTAURANT', label: 'Restaurant', one: 'restaurant', plural: 'restaurants' },
  { value: 'THEATER', label: 'Theater', one: 'theater', plural: 'theaters' },
  { value: 'OTHER', label: 'Other', one: 'other venue', plural: 'other venues' },
]

export function kindLabel(value: string): string {
  return VENUE_KINDS.find(k => k.value === value)?.label ?? value.replace(/_/g, ' ').toLowerCase()
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export const upcomingCount = (venue: Pick<VenueListing, '_count'>) => venue._count?.events ?? 0

export function filterVenues(
  venues: VenueListing[],
  filters: VenueFilters,
  { query, favoriteIds }: { query: string, favoriteIds: ReadonlySet<string> },
): VenueListing[] {
  const wanted = fold(query.trim())
  return venues.filter(v =>
    (!filters.upcomingOnly || upcomingCount(v) > 0)
    && (!filters.towns.length || (!!v.city && filters.towns.includes(v.city)))
    && (!filters.kinds.length || filters.kinds.includes(v.venueType))
    && (!filters.mineOnly || favoriteIds.has(v.id))
    && (!wanted || fold(v.name).includes(wanted)))
}

/** A to Z, so a venue someone knows is easy to find. */
export function sortVenues<V extends VenueListing>(venues: V[]): V[] {
  return [...venues].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

/** How many filters differ from the defaults, for the Filters button. Each town and kind counts. */
export function venueFiltersSet(filters: VenueFilters): number {
  return filters.towns.length + filters.kinds.length
    + (filters.upcomingOnly ? 0 : 1) + (filters.mineOnly ? 1 : 0)
}

export type VenueSection = 'where' | 'kind' | 'show'
export type VenueHeadlinePart = string | { text: string, section: VenueSection }

function joinWords(items: string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/**
 * "38 venues with events coming up in Pioneer Valley." The parts that a filter
 * sets are underlined and open that filter; the sentence names only what is set.
 */
export function venuesHeadline(
  filters: VenueFilters,
  // onMap: the list is what the map beside it shows
  // names: what to call a town that is not called by its own name
  { count, onMap, names = {} }: { count: number, onMap: boolean, names?: Record<string, string> },
): VenueHeadlinePart[] {
  const parts: VenueHeadlinePart[] = [`${count} `]
  if (filters.mineOnly) parts.push('of ', { text: 'your', section: 'show' }, ' ')
  if (filters.kinds.length) {
    const kinds = VENUE_KINDS.filter(k => filters.kinds.includes(k.value))
    // One of a kind: "1 club", but "1 of your clubs"
    const named = count === 1 && kinds.length === 1 && !filters.mineOnly ? kinds[0]!.one : joinWords(kinds.map(k => k.plural))
    parts.push({ text: named, section: 'kind' })
  } else {
    parts.push(count === 1 && !filters.mineOnly ? 'venue' : 'venues')
  }
  if (filters.upcomingOnly) parts.push(' ', { text: 'with events coming up', section: 'show' })
  if (filters.towns.length) parts.push(' in ', { text: joinWords(filters.towns.map(town => names[town] ?? town)), section: 'where' })
  else if (onMap) parts.push(' on the map')
  parts.push('.')
  return parts
}

/** "Next: Sat, Dec 26 · Darlingside", the day as the venue's clock has it. */
export function nextEventText(next: { title: string, startsAt: string | Date }, timeZone: string): string {
  const day = new Date(next.startsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone })
  return `Next: ${day} · ${next.title}`
}

export function eventsComingText(count: number): string {
  return `${count} event${count === 1 ? '' : 's'} coming up`
}

export interface AreaTowns {
  area: string
  // All the area's venues are in this one town, so the area's name is enough
  oneTown: boolean
  towns: Array<{ name: string, count: number }>
}

/** The area each town is in, by its short name. */
function areasOfTowns(venues: VenueListing[]): Map<string, { slug: string, name: string }> {
  const areas = new Map<string, { slug: string, name: string }>()
  for (const v of venues) {
    if (v.city && v.region && !areas.has(v.city)) areas.set(v.city, { slug: v.region.slug, name: areaLabel(v.region.name) })
  }
  return areas
}

/** A town that is all of its area goes by the area's name: New York is Manhattan. `all` is every venue. */
export function townNames(all: VenueListing[]): Record<string, string> {
  const areas = [...areasOfTowns(all)]
  return Object.fromEntries(areas
    .filter(([, area]) => area.slug !== HOLDING_AREA_SLUG && areas.filter(([, other]) => other.slug === area.slug).length === 1)
    .map(([town, area]) => [town, area.name]))
}

/**
 * The Where filter's towns, under the area each is in: the visitor's own area
 * first, then the rest by name. Each count is of the venues shown; a ticked town
 * stays listed with none. `all` says which area a town is in.
 */
export function townsByArea(shown: VenueListing[], all: VenueListing[], ticked: string[], homeSlug: string | null): AreaTowns[] {
  const areaOf = areasOfTowns(all)
  const names = townNames(all)
  const counts = new Map<string, number>(ticked.map(t => [t, 0]))
  for (const v of shown) {
    if (v.city) counts.set(v.city, (counts.get(v.city) ?? 0) + 1)
  }
  const groups = new Map<string, AreaTowns & { slug: string }>()
  for (const [name, count] of counts) {
    const area = areaOf.get(name)
    if (!area) continue
    const group = groups.get(area.slug) ?? { slug: area.slug, area: area.name, oneTown: name in names, towns: [] }
    group.towns.push({ name, count })
    groups.set(area.slug, group)
  }
  return [...groups.values()]
    .sort((a, b) => Number(b.slug === homeSlug) - Number(a.slug === homeSlug) || a.area.localeCompare(b.area))
    .map(({ area, oneTown, towns }) => ({ area, oneTown, towns: towns.sort((a, b) => a.name.localeCompare(b.name)) }))
}

/** The map view the venues page keeps for the visit, and the area it was in */
export interface KeptMapView {
  area: string | null
  view: MapBounds
}

/**
 * Where the venues map opens: where the visitor left it, coming back in the
 * same area, otherwise on the area.
 */
export function mapViewToOpen(kept: KeptMapView | null, area: string | null, onArea: MapBounds | null): MapBounds | null {
  return kept && kept.area === area ? kept.view : onArea
}

/** The edges of what the map shows, to open on again; none for a distance round a point */
export function mapView(area: MapAreaFilter): MapBounds | null {
  if (area.kind !== 'bounds') return null
  return { north: area.north, south: area.south, east: area.east, west: area.west }
}

/** What the map should show to take in the places ticked, or null when it shows them all already. */
export function viewOfPlaces(venues: VenueListing[], shown: MapAreaFilter | null): MapBounds | null {
  const placed = venues.filter(v => v.latitude != null && v.longitude != null)
  if (!placed.length || (shown && placed.every(v => inMapArea(v, shown)))) return null
  const lats = placed.map(v => v.latitude!)
  const lngs = placed.map(v => v.longitude!)
  return { north: Math.max(...lats), south: Math.min(...lats), east: Math.max(...lngs), west: Math.min(...lngs) }
}

const TILE = 256
const DEGREE = Math.PI / 180

/**
 * What a map in a box of this many pixels shows once it is fitted to a view: the
 * same middle, at the closest whole zoom that takes the view in. The same sums
 * as Leaflet's fitBounds, so a list can match a map that is not on screen yet.
 */
export function fittedView(view: MapBounds, box: { width: number, height: number }): MapBounds {
  if (!(box.width > 0 && box.height > 0)) return view
  // Places on a world one unit across
  const x = (lng: number) => lng / 360 + 0.5
  const y = (lat: number) => 0.5 - Math.asinh(Math.tan(lat * DEGREE)) / (2 * Math.PI)
  const lng = (at: number) => (at - 0.5) * 360
  const lat = (at: number) => Math.atan(Math.sinh((0.5 - at) * 2 * Math.PI)) / DEGREE

  const [west, east, north, south] = [x(view.west), x(view.east), y(view.north), y(view.south)]
  const closest = Math.log2(Math.min(box.width / (east - west), box.height / (south - north)) / TILE)
  if (!Number.isFinite(closest)) return view
  // Within a hundredth of a zoom counts as fitting, so a view fits its own box
  const zoom = Math.floor(Math.round(closest * 100) / 100)
  const world = TILE * 2 ** zoom
  const [halfWidth, halfHeight] = [box.width / world / 2, box.height / world / 2]
  const [midX, midY] = [(west + east) / 2, (north + south) / 2]
  return { west: lng(midX - halfWidth), east: lng(midX + halfWidth), north: lat(midY - halfHeight), south: lat(midY + halfHeight) }
}
