// The visitor's area and the areas they can choose from. Pure; the state lives in
// useCurrentRegion and useArea.

export interface Area {
  id: string
  name: string
  slug: string
  centroidLat?: number | null
  centroidLng?: number | null
  /** Miles around the centre that a map of the area shows. */
  defaultRadius?: number | null
}

export interface MapBounds {
  north: number
  south: number
  east: number
  west: number
}

// Matches HOLDING_REGION_SLUG on the server: where venues wait to be placed
export const HOLDING_AREA_SLUG = 'other'

// Where the visitor's area is looked up from when no map position is saved
export const DEFAULT_MAP_CENTRE = { lat: 42.32, lng: -72.63 }

/** What the control offers: the regions list as the server gave it to this visitor. */
export function areaChoices(regions: Area[] | null | undefined): Area[] {
  return (regions ?? []).filter(r => r.slug !== HOLDING_AREA_SLUG)
}

/**
 * An area that came from somewhere other than the list (the account, the map
 * position), as the list has it, or null when the list does not have it.
 */
export function listedArea(area: { id: string } | null | undefined, choices: Area[]): Area | null {
  if (!area) return null
  return areaChoices(choices).find(c => c.id === area.id) ?? null
}

export function areaLabel(name: string): string {
  return name.replace(/^the\s+/i, '')
}

/**
 * An area's name as it reads inside a sentence ("around the Pioneer Valley"):
 * the full name, with the "the" that the short label drops. Never the slug.
 */
export function areaNameInSentence(slug: string, names: Record<string, string>, choices: Area[]): string | null {
  return names[slug] ?? choices.find(c => c.slug === slug)?.name ?? null
}

/**
 * The name to show for an area a filter names by its slug: the one that came
 * with the events, else the one in the list this visitor was given. Never the
 * slug itself, which could be a hidden area's.
 */
export function areaNameFor(slug: string, names: Record<string, string>, choices: Area[]): string | null {
  const name = names[slug] ?? choices.find(c => c.slug === slug)?.name
  return name ? areaLabel(name) : null
}

export interface FooterArea {
  /** As it reads in a sentence. */
  name: string
  /** There is another area to change to. */
  canChange: boolean
  /** One radio per area, in list order. */
  options: Array<{ id: string, label: string, current: boolean }>
}

/** What the footer shows: nothing until the visitor's area is known and listed. */
export function footerArea(choices: Area[], current: { id: string } | null | undefined): FooterArea | null {
  const area = listedArea(current, choices)
  if (!area) return null
  return {
    name: area.name,
    canChange: choices.length > 1,
    options: choices.map(c => ({ id: c.id, label: areaLabel(c.name), current: c.id === area.id })),
  }
}

/**
 * Why a device shows an area nobody chose: it is a guess for this visitor
 * ('near'), or they are too far from every area to have one ('far').
 */
export type AreaNote = 'near' | 'far'

/** The line above a list of events or venues for someone whose area was guessed. */
export function areaNoteText(note: AreaNote | null, area: Pick<Area, 'name'> | null, list: 'events' | 'venues' = 'events'): { before: string, change: string } | null {
  if (!note || !area) return null
  return note === 'far'
    ? { before: `We don't have ${list} near you yet, so this is ${area.name}.`, change: 'Pick another area' }
    : { before: `Showing ${list} around ${area.name}. Not your area?`, change: 'Change it' }
}

/**
 * The one area the list shows, when that is all that decides where it looks: not
 * several, nor a town or venue. `byDefault` is the area it shows while the
 * filters name no place.
 */
export function onlyAreaShown(
  filters: { selectedRegions: string[], selectedCities: string[], selectedVenueIds: string[] },
  byDefault: string | null,
): string | null {
  if (filters.selectedCities.length > 0 || filters.selectedVenueIds.length > 0 || filters.selectedRegions.length > 1) return null
  return filters.selectedRegions[0] ?? byDefault
}

/** The centre of the map view saved on this device, if there is one. */
export function savedMapCentre(raw: string | null): { lat: number, lng: number } | null {
  if (!raw) return null
  let bounds: unknown
  try {
    bounds = JSON.parse(raw)
  } catch {
    return null
  }
  if (!bounds || typeof bounds !== 'object') return null
  const { north, south, east, west } = bounds as Record<string, unknown>
  if (![north, south, east, west].every(n => typeof n === 'number' && Number.isFinite(n))) return null
  return { lat: ((north as number) + (south as number)) / 2, lng: ((east as number) + (west as number)) / 2 }
}

/** A map view reaching `miles` each way from a point. */
export function boundsAround(lat: number, lng: number, miles: number): MapBounds {
  const MILES_PER_DEGREE = 69
  const dLat = miles / MILES_PER_DEGREE
  const dLng = miles / (MILES_PER_DEGREE * Math.cos(lat * Math.PI / 180))
  return { north: lat + dLat, south: lat - dLat, east: lng + dLng, west: lng - dLng }
}

const FALLBACK_RADIUS_MILES = 25

/** The map view that shows an area, or null when it has no centre. */
export function areaMapView(area: Area | null | undefined, scale = 1): MapBounds | null {
  if (typeof area?.centroidLat !== 'number' || typeof area.centroidLng !== 'number') return null
  return boundsAround(area.centroidLat, area.centroidLng, (area.defaultRadius ?? FALLBACK_RADIUS_MILES) * scale)
}
