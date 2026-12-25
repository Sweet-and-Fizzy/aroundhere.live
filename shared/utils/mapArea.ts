/**
 * The part of the map a list of events is narrowed to: what the map shows (its
 * four edges), or a distance round a point. The browser and the server both
 * decide which venues are in it from here, so the count beside the map and the
 * events listed agree. The same two parameters carry it in an API request, in
 * the page's address and in the saved filters.
 */

export interface MapBoundsArea {
  kind: 'bounds'
  south: number
  west: number
  north: number
  east: number
}

export interface MapNearArea {
  kind: 'near'
  lat: number
  lng: number
  miles: number
}

export type MapAreaFilter = MapBoundsArea | MapNearArea

/** `mapBounds=south,west,north,east` and `mapNear=lat,lng,miles`; only one at a time. */
export const MAP_AREA_KEYS = ['mapBounds', 'mapNear'] as const

export const MAX_MAP_MILES = 100

// Plain decimals only: no exponent, sign other than a minus, space or empty part
const DEGREES = /^-?\d{1,3}(\.\d{1,8})?$/
const MILES = /^\d{1,3}(\.\d{1,2})?$/

function numbers(value: unknown, count: number, last: RegExp = DEGREES): number[] | null {
  if (typeof value !== 'string') return null
  const parts = value.split(',')
  if (parts.length !== count) return null
  if (!parts.every((part, i) => (i === count - 1 ? last : DEGREES).test(part))) return null
  return parts.map(Number)
}

const isLat = (n: number) => n >= -90 && n <= 90
const isLng = (n: number) => n >= -180 && n <= 180

/** The edges of a view, or null for anything but four in-range numbers with south below north and west before east. */
export function parseMapBounds(value: unknown): MapBoundsArea | null {
  const parsed = numbers(value, 4)
  if (!parsed) return null
  const [south, west, north, east] = parsed as [number, number, number, number]
  if (!isLat(south) || !isLat(north) || !isLng(west) || !isLng(east)) return null
  if (south >= north || west >= east) return null
  return { kind: 'bounds', south, west, north, east }
}

/** A point and a distance in miles (above 0, at most MAX_MAP_MILES), or null. */
export function parseMapNear(value: unknown): MapNearArea | null {
  const parsed = numbers(value, 3, MILES)
  if (!parsed) return null
  const [lat, lng, miles] = parsed as [number, number, number]
  if (!isLat(lat) || !isLng(lng) || miles <= 0 || miles > MAX_MAP_MILES) return null
  return { kind: 'near', lat, lng, miles }
}

/**
 * The map area a query names. A parameter that is present and wrong (or both
 * at once) is `invalid`, which is never the same as no map area: the caller
 * must refuse it or find nothing, not list everything.
 */
export function readMapArea(query: Record<string, unknown>): { area: MapAreaFilter | null, invalid: boolean } {
  const hasBounds = query.mapBounds !== undefined
  const hasNear = query.mapNear !== undefined
  if (!hasBounds && !hasNear) return { area: null, invalid: false }
  if (hasBounds && hasNear) return { area: null, invalid: true }
  const area = hasBounds ? parseMapBounds(query.mapBounds) : parseMapNear(query.mapNear)
  return { area, invalid: !area }
}

// About a metre, and short enough for an address. (A -0 here never gets out:
// boundsArea and nearArea hand on what the parser reads back, which is 0.)
function round(n: number): number {
  return Number(n.toFixed(5))
}

function clamp(n: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, n))
}

/** A map's view as an area to send: rounded, kept inside the world. Null for a view with no size. */
export function boundsArea(view: { south: number, west: number, north: number, east: number }): MapBoundsArea | null {
  const area: MapBoundsArea = {
    kind: 'bounds',
    south: round(clamp(view.south, 90)),
    west: round(clamp(view.west, 180)),
    north: round(clamp(view.north, 90)),
    east: round(clamp(view.east, 180)),
  }
  return parseMapBounds(mapAreaQuery(area).mapBounds)
}

/** A point and distance as an area to send. Null for a distance that cannot be sent. */
export function nearArea(centre: { lat: number, lng: number }, miles: number): MapNearArea | null {
  const area: MapNearArea = { kind: 'near', lat: round(clamp(centre.lat, 90)), lng: round(clamp(centre.lng, 180)), miles: Number(miles.toFixed(2)) }
  return parseMapNear(mapAreaQuery(area).mapNear)
}

/** The parameter for an area, the same in a request, the address and the saved filters. */
export function mapAreaQuery(area: MapAreaFilter | null | undefined): { mapBounds?: string, mapNear?: string } {
  if (!area) return {}
  return area.kind === 'bounds'
    ? { mapBounds: [area.south, area.west, area.north, area.east].join(',') }
    : { mapNear: [area.lat, area.lng, area.miles].join(',') }
}

// Haversine distance in miles
function distanceMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3959
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export interface MapPoint {
  latitude?: number | null
  longitude?: number | null
}

/**
 * Whether a venue is in the area: inside the edges or within the distance,
 * the edge and the distance themselves included. A venue with no coordinates
 * is in no map area.
 */
export function inMapArea(point: MapPoint, area: MapAreaFilter): boolean {
  const { latitude, longitude } = point
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false
  if (area.kind === 'bounds') {
    return latitude >= area.south && latitude <= area.north && longitude >= area.west && longitude <= area.east
  }
  return distanceMiles(area.lat, area.lng, latitude, longitude) <= area.miles
}

export function venueIdsInMapArea<V extends MapPoint & { id: string }>(venues: V[], area: MapAreaFilter): string[] {
  return venues.filter(venue => inMapArea(venue, area)).map(venue => venue.id)
}

/** A view that shows the whole area, for a map to open on. */
export function areaView(area: MapAreaFilter): { south: number, west: number, north: number, east: number } {
  if (area.kind === 'bounds') return { south: area.south, west: area.west, north: area.north, east: area.east }
  const lat = area.miles / 69.0975
  const lng = lat / Math.max(0.01, Math.cos(area.lat * Math.PI / 180))
  return { south: area.lat - lat, west: area.lng - lng, north: area.lat + lat, east: area.lng + lng }
}
