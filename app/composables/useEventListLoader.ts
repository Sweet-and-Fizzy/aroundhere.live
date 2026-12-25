/**
 * The home page's list of events: what is asked of the server and when.
 *
 * What is saved and what is asked for are kept apart. The filters, as saved and
 * as shown in the address, change on their own in two ways only: with no place
 * named they are set to the visitor's home area once it is known from their own
 * list of areas, and an area that list does not have gives way to the home area.
 * Neither happens once the person has acted on where the list looks.
 *
 * A request never waits for more than a first visit's short wait. Filters that
 * name a place go as they are. With no place named the request carries an area
 * of its own, from useArea: the home area, else the one stored on the device,
 * else the site's default or the first listed. That area is for the request
 * alone (the server gives nothing for an area this visitor may not see) and the
 * list is asked for again if the home area turns out to be another. While the
 * map narrows the list no area goes with the request: the map is the place.
 */
import { computed, ref, watch, type Ref } from 'vue'
import type { EventFilters } from './useEvents'
import type { FilterVenue } from './useEventFilters'

export interface EventListApi {
  error: Ref<string | null>
  fetchEvents: (filters: EventFilters) => Promise<unknown>
  searchEvents: (filters: EventFilters) => Promise<unknown>
}

export function useEventListLoader(venues: Ref<FilterVenue[]>, api: EventListApi) {
  const {
    apiFilters,
    pendingVenueSlugs,
    restore,
    resolvePendingVenues,
    autoSelectRegion,
    keepListedRegions,
    requestNeedsArea,
    persist,
  } = useEventFilters()
  const { areaSlug, areaPending, listed, current: homeArea } = useArea()

  // The home area, once it is known from the list this visitor was given
  const knownHome = computed(() => {
    const slug = homeArea.value?.slug
    return slug && listed.value?.includes(slug) ? slug : undefined
  })
  // No place is named and there is no area to ask for
  const lacksArea = computed(() => requestNeedsArea() && !areaSlug.value)
  // What to ask the server for: the filters, with an area when they name no place
  const requestFilters = computed<EventFilters>(() =>
    requestNeedsArea() && areaSlug.value ? { ...apiFilters.value, regions: [areaSlug.value] } : apiFilters.value)

  // The filters behind the events on screen; facets, paging and the search hints follow these
  const currentFilters = ref<EventFilters>({})
  // A first visit's request is held, for a moment, until there is an area to ask for
  const waitingForArea = computed(() => lacksArea.value && areaPending.value)

  // Fetch only when the filters actually differ from the last request, since the
  // computed filters re-evaluate on unrelated changes (favorites loading, restores)
  // Kept across navigations, since the loaded events persist in useState too
  const lastRequestKey = useState('event-filters-last-request', () => '')
  async function requestEvents(filters: EventFilters) {
    const key = JSON.stringify(filters)
    if (key === lastRequestKey.value) return
    lastRequestKey.value = key
    currentFilters.value = filters
    if (filters.q) {
      await api.searchEvents(filters)
    } else {
      await api.fetchEvents(filters)
    }
    // Let the same filters be tried again after a failure
    if (api.error.value && lastRequestKey.value === key) {
      lastRequestKey.value = ''
    }
  }

  // The two automatic changes to the filters themselves
  function applyArea() {
    if (listed.value) keepListedRegions(listed.value)
    autoSelectRegion(knownHome.value)
  }

  // Ask for the list, unless a venue link is still being looked up or there is
  // no area to ask for: with no place named, the list is never every area's
  function ask() {
    if (pendingVenueSlugs.value.length > 0 || lacksArea.value) return
    requestEvents(requestFilters.value)
  }

  let searchTimeout: ReturnType<typeof setTimeout> | undefined
  let stops: Array<() => void> = []

  /** Call when the page is mounted: saved filters only exist in the browser. */
  function start() {
    restore(venues.value)
    applyArea()

    // Reflect the restored filters in the URL right away, so it can be shared
    persist(venues.value)

    // Events persist across navigations via useState, so a return trip with the same
    // filters shows them as-is; a link with new filters fetches
    if (JSON.stringify(requestFilters.value) === lastRequestKey.value) {
      currentFilters.value = requestFilters.value
    } else {
      ask()
    }

    stops = [
      // Registered after the first request so restoring doesn't fetch twice.
      // Fires for a change of filters, the area arriving, the list arriving
      // late, Reset, someone signing in or out.
      watch([requestFilters, listed], ([next], [prev]) => {
        applyArea()
        persist(venues.value)
        clearTimeout(searchTimeout)
        // Typing in search waits for a pause; any other change fetches right away
        const onlySearchChanged = next.q !== prev.q && JSON.stringify({ ...next, q: undefined }) === JSON.stringify({ ...prev, q: undefined })
        if (onlySearchChanged) {
          searchTimeout = setTimeout(ask, 300)
        } else {
          ask()
        }
      }),
      watch(venues, list => resolvePendingVenues(list)),
    ]
  }

  /** Call when the page is unmounted. */
  function stop() {
    clearTimeout(searchTimeout)
    for (const end of stops) end()
    stops = []
  }

  return { currentFilters, waitingForArea, start, stop }
}
