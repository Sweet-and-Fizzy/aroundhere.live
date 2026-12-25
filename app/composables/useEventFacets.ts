/**
 * The counts beside each filter option, for the filters behind the events on
 * screen. Fetched by hand (a useFetch watch moved the scroll position). Answers
 * apply in the order asked: an older request's answer never replaces a newer one's.
 */
import { computed, ref, watch, type Ref } from 'vue'
import { sendsMapArea, type EventFilters } from './useEvents'

export interface FacetsData {
  venueCounts: Record<string, number>
  genreCounts: Record<string, number>
  typeCounts: Record<string, number>
  cityCounts: Record<string, number>
  cityRegions: Record<string, string>
  regionNames?: Record<string, string>
  musicCount: number
  nonMusicCount: number
}

function facetParams(filters: EventFilters): Record<string, string> {
  const params: Record<string, string> = {}
  if (filters.q) params.q = filters.q
  if (filters.startDate) params.startDate = filters.startDate
  if (filters.endDate) params.endDate = filters.endDate
  if (filters.venueIds?.length) params.venueIds = filters.venueIds.join(',')
  if (filters.mapBounds) params.mapBounds = filters.mapBounds
  if (filters.mapNear) params.mapNear = filters.mapNear
  if (filters.genres?.length) params.genres = filters.genres.join(',')
  if (filters.cities?.length) params.cities = filters.cities.join(',')
  if (filters.eventTypes?.length) params.eventTypes = filters.eventTypes.join(',')
  if (filters.musicOnly !== undefined) params.musicOnly = String(filters.musicOnly)
  if (filters.nonMusicOnly) params.nonMusicOnly = 'true'
  if (filters.regions?.length) params.regions = filters.regions.join(',')
  if (filters.favoriteArtistIds?.length) params.favoriteArtistIds = filters.favoriteArtistIds.join(',')
  if (filters.favoriteVenueIds?.length) params.favoriteVenueIds = filters.favoriteVenueIds.join(',')
  if (filters.favoriteGenres?.length) params.favoriteGenres = filters.favoriteGenres.join(',')
  if (filters.favoritesOnly) params.favoritesOnly = 'true'
  return params
}

export function useEventFacets(currentFilters: Ref<EventFilters>) {
  const data = ref<FacetsData | null>(null)
  const params = computed(() => facetParams(currentFilters.value))
  let requests = 0

  // Follows the filters, not the parameters: nowhere and everywhere send the same ones
  // Nowhere to count, or a map narrowing whose area would not be sent
  const nowhere = computed(() => currentFilters.value.nowhere === true || !sendsMapArea(currentFilters.value, params.value))

  watch(() => [params.value, nowhere.value] as const, async ([next, nowhere], previous) => {
    if (previous && JSON.stringify(next) === JSON.stringify(previous[0]) && nowhere === previous[1]) return
    const request = ++requests
    // Nowhere to count: nothing at once, with no request
    if (nowhere) {
      data.value = { venueCounts: {}, genreCounts: {}, typeCounts: {}, cityCounts: {}, cityRegions: {}, regionNames: {}, musicCount: 0, nonMusicCount: 0 }
      return
    }
    try {
      const answer = await $fetch<FacetsData>('/api/events/facets', { params: next })
      if (request === requests) data.value = answer
    } catch {
      // The counts stay as they were
    }
  }, { immediate: true })

  return { facets: computed(() => data.value ?? undefined) }
}
