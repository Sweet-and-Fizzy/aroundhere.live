/**
 * The visitor's area, one value shared by every page. useArea decides what it
 * is and when it changes; this only holds it.
 */
import { computed, reactive } from 'vue'

interface Region {
  id: string
  name: string
  slug: string
  centroidLat?: number | null
  centroidLng?: number | null
}

// Global state - shared across all components
const state = reactive<{ region: Region | null }>({ region: null })

export function useCurrentRegion() {
  const config = useRuntimeConfig()

  function setRegion(region: Region | null) {
    state.region = region
  }

  /**
   * Get the region name, falling back to config if not yet loaded
   */
  const regionName = computed(() => {
    return state.region?.name || config.public.regionName || 'the area'
  })

  return {
    region: computed(() => state.region),
    regionName,
    regionSlug: computed(() => state.region?.slug || null),
    // True once the area has been worked out
    loaded: computed(() => state.region !== null),
    setRegion,
  }
}
