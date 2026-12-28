import type { Prisma } from '@prisma/client'
import { fromZonedTime } from 'date-fns-tz'
import { PUBLIC_ONLY } from './region-visibility'
import { mapAreaOf } from './map-area'
import type { MapAreaFilter } from '../../shared/utils/mapArea'

/**
 * Filters shared by the events list and the filter facet counts, so the counts
 * next to each filter option match what picking that option would show
 */
export interface EventListFilters {
  startDate: Date
  endDate?: Date
  // Region slugs as sent; resolve them to regionIds (visibleRegionIds) before
  // building conditions. Unresolved, or resolved to none, they match nothing.
  regions?: string[]
  regionIds?: string[]
  regionId?: string
  venueId?: string
  venueIds?: string[]
  genres?: string[]
  state?: string
  city?: string
  cities?: string[]
  musicOnly: boolean
  nonMusicOnly: boolean
  eventType?: string
  eventTypes?: string[]
  favoriteArtistIds?: string[]
  favoriteVenueIds?: string[]
  favoriteGenres?: string[]
  // Set by the handler from regionAccess(), never from the address: events in
  // hidden regions are left out unless this is true
  includeHidden?: boolean
  // A favorites switch is on; with no favorites given the list is empty
  favoritesOnly?: boolean
  // The account's own area, set by the handler when favoritesNeedAccountArea
  // says so. Favorite artists and genres are kept to it when the page names
  // no region; left unset or null they match nothing.
  accountAreaId?: string | null
  // The part of the map the list is narrowed to. The handler looks up the
  // venues inside it (mapAreaVenues) into mapVenueIds; unresolved, or resolved
  // to none, it matches nothing.
  mapArea?: MapAreaFilter
  mapVenueIds?: string[]
}

/**
 * A map area keeps events to the venues inside it. It is one more condition,
 * beside the rule on hidden regions and never in its place, and no count
 * leaves it out.
 */
export function mapAreaCondition(filters: Pick<EventListFilters, 'mapArea' | 'mapVenueIds'>): Prisma.EventWhereInput | undefined {
  return filters.mapArea ? { venueId: { in: filters.mapVenueIds ?? [] } } : undefined
}

// The regions named by slug, as ids. Slugs of which none was found (or that no
// handler looked up) are an empty list, which matches nothing: an unknown or
// hidden area never means every area.
function namedRegionIds(filters: EventListFilters): string[] | undefined {
  return filters.regionIds ?? (filters.regions?.length ? [] : undefined)
}

function namesRegion(filters: EventListFilters): boolean {
  return !!namedRegionIds(filters) || !!filters.regionId
}

// A region or a map area: either is the place the favorite switches keep to
function namesArea(filters: EventListFilters): boolean {
  return namesRegion(filters) || !!filters.mapArea
}

/**
 * A favorite artist or genre can turn up in any area, so those switches keep
 * to the regions or the map area on the page or, when there is neither, to
 * the account's area.
 * True when the handler has to supply that area (and stop the response being
 * stored by a shared cache). A favorite venue is a place the person chose, so
 * it needs no area.
 */
export function favoritesNeedAccountArea(filters: EventListFilters): boolean {
  return (!!filters.favoriteArtistIds?.length || !!filters.favoriteGenres?.length) && !namesArea(filters)
}

export type EventFacet = 'venue' | 'genre' | 'type' | 'city'

function list(value: unknown): string[] | undefined {
  return typeof value === 'string' && value ? value.split(',') : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

/**
 * Parse list/facet query params. Dates are whole days in the given timezone,
 * and the start defaults to today there.
 */
export function parseEventListQuery(query: Record<string, unknown>, timezone: string): EventListFilters {
  const startDay = text(query.startDate) ?? new Date().toLocaleDateString('en-CA', { timeZone: timezone })
  const endDay = text(query.endDate)

  return {
    startDate: fromZonedTime(`${startDay}T00:00:00`, timezone),
    endDate: endDay ? fromZonedTime(`${endDay}T23:59:59.999`, timezone) : undefined,
    regions: list(query.regions),
    regionId: text(query.regionId),
    venueId: text(query.venueId),
    venueIds: list(query.venueIds),
    genres: list(query.genres),
    state: text(query.state),
    city: text(query.city),
    cities: list(query.cities),
    // Music only unless musicOnly=false; nonMusicOnly=true wins over both
    musicOnly: query.musicOnly !== 'false',
    nonMusicOnly: query.nonMusicOnly === 'true',
    eventType: text(query.eventType),
    eventTypes: list(query.eventTypes),
    favoriteArtistIds: list(query.favoriteArtistIds),
    favoriteVenueIds: list(query.favoriteVenueIds),
    favoriteGenres: list(query.favoriteGenres),
    favoritesOnly: query.favoritesOnly === 'true',
    // Throws a 400 for a malformed one
    mapArea: mapAreaOf(query),
  }
}

const NOT_PRIVATE: Prisma.EventWhereInput = {
  OR: [
    { eventType: { not: 'PRIVATE' } },
    { eventType: null },
  ],
}

// Every type the lists show: classified, and not private
const CLASSIFIED: Prisma.EventWhereInput = { isMusic: { not: null }, ...NOT_PRIVATE }

/**
 * What an event must be for anyone at all to open it: approved, not private,
 * and in an area open to everyone. The single-event calendar download uses
 * exactly these, whoever asks.
 */
export function publicListingConditions(): Prisma.EventWhereInput[] {
  return [{ reviewStatus: 'APPROVED' }, NOT_PRIVATE, PUBLIC_ONLY.event]
}

/** The same rule for an event already loaded. */
export function isPublicListing(event: { reviewStatus: string, eventType: string | null, region: { isPublic: boolean } }): boolean {
  return event.reviewStatus === 'APPROVED' && event.eventType !== 'PRIVATE' && event.region.isPublic
}

/**
 * What the calendar feeds carry, whoever the feed is for: what the site's own
 * lists show a signed-out visitor with no filters chosen. Unlike a single
 * event's page, the lists leave out events that have not been classified yet.
 */
export function feedListingConditions(): Prisma.EventWhereInput[] {
  return [{ reviewStatus: 'APPROVED' }, CLASSIFIED, PUBLIC_ONLY.event]
}

/**
 * Upcoming events as the site's lists show them with nothing chosen, from
 * `now`. The venues list counts a venue's events with this and the venue page
 * lists them with it, so the two always agree. Hidden areas only for someone
 * allowed to see them.
 */
export function upcomingListedEvents(includeHidden: boolean, now = new Date()): Prisma.EventWhereInput {
  const listed = parseEventListQuery({ musicOnly: 'false' }, 'America/New_York')
  // From now, so an event that has already started is not counted as coming up
  listed.startDate = now
  if (includeHidden) listed.includeHidden = true
  return { AND: eventFilterConditions(listed) }
}

/**
 * Conditions to AND together for the given filters. `omit` leaves out the filter
 * a facet counts, so each option's count is what selecting it would show.
 */
export function eventFilterConditions(filters: EventListFilters, omit?: EventFacet): Prisma.EventWhereInput[] {
  const conditions: Prisma.EventWhereInput[] = [
    {
      startsAt: {
        gte: filters.startDate,
        ...(filters.endDate && { lte: filters.endDate }),
      },
    },
    { reviewStatus: 'APPROVED' },
    { isCancelled: false },
  ]
  if (!filters.includeHidden) conditions.push(PUBLIC_ONLY.event)

  // Specific types replace the music/non-music filter; type counts cover every
  // classified event
  const eventTypes = filters.eventTypes?.length ? filters.eventTypes : undefined
  if (omit === 'type') {
    conditions.push(CLASSIFIED)
  } else if (eventTypes) {
    conditions.push({ eventType: { in: eventTypes as Prisma.EnumEventTypeNullableFilter['in'] } })
  } else if (filters.eventType) {
    conditions.push({ eventType: filters.eventType as Prisma.EnumEventTypeNullableFilter })
  } else if (filters.nonMusicOnly) {
    conditions.push({ isMusic: false, ...NOT_PRIVATE })
  } else if (filters.musicOnly) {
    conditions.push({ isMusic: true, ...NOT_PRIVATE })
  } else {
    conditions.push(CLASSIFIED)
  }

  // Regions and cities share the location picker, so city counts ignore both
  if (omit !== 'city') {
    const regionIds = namedRegionIds(filters)
    if (regionIds) {
      conditions.push({ regionId: { in: regionIds } })
    } else if (filters.regionId) {
      conditions.push({ regionId: filters.regionId })
    }
    if (filters.cities?.length) {
      conditions.push({ venue: { city: { in: filters.cities } } })
    } else if (filters.city) {
      conditions.push({ venue: { city: { contains: filters.city, mode: 'insensitive' } } })
    }
  }
  if (filters.state) {
    conditions.push({ venue: { state: { equals: filters.state, mode: 'insensitive' } } })
  }

  if (omit !== 'venue') {
    if (filters.venueIds?.length) {
      conditions.push({ venueId: { in: filters.venueIds } })
    } else if (filters.venueId) {
      conditions.push({ venueId: filters.venueId })
    }
  }

  const inMapArea = mapAreaCondition(filters)
  if (inMapArea) conditions.push(inMapArea)

  if (omit !== 'genre' && filters.genres?.length) {
    conditions.push({ canonicalGenres: { hasSome: filters.genres.map(g => g.toLowerCase()) } })
  }

  // Favorites match any of the chosen kinds. Artists and genres stay in the
  // regions or the map area on the page, which are their own conditions above
  // (city counts leave the regions out, as they do for every filter), or else
  // in the account's area; with none of them they match nothing.
  const ownArea: Prisma.EventWhereInput = namesArea(filters)
    ? {}
    : { regionId: filters.accountAreaId || { in: [] } }
  const favorites: Prisma.EventWhereInput[] = []
  if (filters.favoriteArtistIds?.length) {
    favorites.push({ ...ownArea, eventArtists: { some: { artistId: { in: filters.favoriteArtistIds } } } })
  }
  if (filters.favoriteVenueIds?.length) {
    favorites.push({ venueId: { in: filters.favoriteVenueIds } })
  }
  if (filters.favoriteGenres?.length) {
    favorites.push({ ...ownArea, canonicalGenres: { hasSome: filters.favoriteGenres.map(g => g.toLowerCase()) } })
  }
  if (favorites.length > 0) {
    conditions.push({ OR: favorites })
  } else if (filters.favoritesOnly) {
    conditions.push({ id: { in: [] } })
  }

  return conditions
}
