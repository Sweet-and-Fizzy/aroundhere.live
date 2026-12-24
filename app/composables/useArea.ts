/**
 * The device's home area, shared by every page.
 *
 * It is stored on the device and is what the home page opens on when its
 * filters name no place, and what the venues page and the footer show. (The
 * playlist page keeps its own choice of region, defaulting to this one.) It is
 * chosen in the footer's "Change area" (or by setHomeArea). Until then it is a
 * default: the account's area for someone signed in, else the region nearest
 * the saved map position when the device was first seen.
 *
 * Changing it resets where the home page list looks. Nothing flows the other
 * way: filters, addresses and maps never change the home area, loading a page
 * never changes the filters, and nothing here writes to the account.
 *
 * An area is only named once it has been found in the list this visitor was
 * given; until then pages fall back to the site's default name.
 */
import { computed } from 'vue'
import { areaChoices, boundsAround, DEFAULT_MAP_CENTRE, listedArea, savedMapCentre, type Area } from '../lib/area'
import { parseFiltersFromQuery } from '../lib/eventFilters'

// { slug, chosen }: chosen once the person has picked it, false while it is a default
const HOME_KEY = 'area'
// The map view every map on the site opens with (VenueMap's persist key)
const MAP_BOUNDS_KEY = 'mapBounds'
const FALLBACK_RADIUS_MILES = 25

interface StoredHome {
  slug: string
  chosen: boolean
}

// Counts loads, so one that finishes after a newer one started changes nothing
let loads = 0

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    // Storage can be unavailable (private mode, blocked site data)
    return null
  }
}

// False when it could not be stored
function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    // Storage can be unavailable
    return false
  }
}

function parseHome(raw: string | null): StoredHome | null {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (!value || typeof value !== 'object') return null
    const { slug, chosen } = value as Record<string, unknown>
    return typeof slug === 'string' && slug ? { slug, chosen: chosen === true } : null
  } catch {
    return null
  }
}

export function useArea() {
  const { region, setRegion } = useCurrentRegion()
  const { loggedIn } = useUserSession()
  const { resetLocation } = useEventFilters()
  const route = useRoute()

  // Only what /api/regions returned for this visitor, fetched in the browser so a
  // list that includes hidden regions is never part of a rendered page
  const areas = useState<Area[]>('area-choices', () => [])
  // Goes up each time the home area changes; maps use it as a key to reopen on
  // the new view
  const picks = useState('area-picks', () => 0)

  // The home area when it could not be stored, kept for this session so that
  // signing in or out does not put the default back
  const unsaved = useState<StoredHome | null>('area-unsaved', () => null)
  // Whether the last load was for someone signed in; null before the first
  const loadedSignedIn = useState<boolean | null>('area-loaded-signed-in', () => null)

  const readHome = (): StoredHome | null => unsaved.value ?? parseHome(read(HOME_KEY))

  // The area to show. Null until the list has it, so one the list lacks is never named.
  const current = computed(() => listedArea(region.value, areas.value))
  const canChange = computed(() => areas.value.length > 1)

  async function fetchAreas(): Promise<Area[]> {
    try {
      const data = await $fetch<{ regions: Area[] }>('/api/regions')
      return areaChoices(data.regions)
    } catch {
      return []
    }
  }

  // The area on the account, read through the preferences the settings page uses
  async function fetchAccountArea(): Promise<{ id: string } | null> {
    try {
      const prefs = await $fetch<{ region: { id: string } | null }>('/api/user/preferences')
      return prefs.region
    } catch {
      return null
    }
  }

  // The region nearest a point
  async function fetchNearest(centre: { lat: number, lng: number }): Promise<Area | null> {
    try {
      const data = await $fetch<{ region: Area | null }>('/api/regions/nearest', { params: { lat: centre.lat, lng: centre.lng } })
      return data.region
    } catch {
      return null
    }
  }

  function storeHome(area: Area, chosen: boolean) {
    const home = { slug: area.slug, chosen }
    unsaved.value = write(HOME_KEY, JSON.stringify(home)) ? null : home
    setRegion(area)
  }

  // Whether the address the page was loaded with names an area, town or venue
  function addressNamesPlace(): boolean {
    const parsed = parseFiltersFromQuery(route.query)
    if (!parsed) return false
    const { selectedRegions, selectedCities, selectedVenueIds } = parsed.filters
    return [selectedRegions, selectedCities, selectedVenueIds, parsed.venueSlugs].some(list => list?.length)
  }

  // The list looks at the area alone, and maps open on it. False when both already did.
  function resetTo(area: Area): boolean {
    if (!resetLocation(area.slug)) return false
    if (typeof area.centroidLat === 'number' && typeof area.centroidLng === 'number') {
      const view = boundsAround(area.centroidLat, area.centroidLng, area.defaultRadius ?? FALLBACK_RADIUS_MILES)
      write(MAP_BOUNDS_KEY, JSON.stringify(view))
    }
    picks.value++
    return true
  }

  /**
   * Work out the home area. Run in the browser when a page is first loaded and
   * again when someone signs in or out. Pages see nothing until it has settled.
   */
  async function load() {
    const run = ++loads
    // After signing in or out, what was held was the last person's: their list can
    // include areas this one may not see, so none of it stays up while this loads
    const personChanged = loadedSignedIn.value !== null && loadedSignedIn.value !== loggedIn.value
    loadedSignedIn.value = loggedIn.value
    if (personChanged) {
      areas.value = []
      setRegion(null)
    }

    const [list, account, guess] = await Promise.all([
      fetchAreas(),
      loggedIn.value ? fetchAccountArea() : null,
      readHome() ? null : fetchNearest(savedMapCentre(read(MAP_BOUNDS_KEY)) ?? DEFAULT_MAP_CENTRE),
    ])
    if (run !== loads) return
    // Read now, not before the requests: a choice made while they were on their
    // way is the one that stands
    const stored = readHome()

    // Without the list nothing can be checked, so nothing is stored or removed and
    // no area is named. For the same person the stored area still stands (and what
    // is on screen stays); with none, the guess does for this visit.
    if (list.length === 0) {
      if (personChanged) return
      if (stored && region.value?.slug !== stored.slug) setRegion({ id: '', name: '', slug: stored.slug })
      if (!stored) setRegion(guess && { ...guess, name: '' })
      return
    }
    areas.value = list

    // An account can hold an area that has since been hidden; it is not used
    const mine = listedArea(account, list)
    const home = list.find(a => a.slug === stored?.slug)

    if (home && stored?.chosen) {
      setRegion(home)
    } else if (home) {
      // Still a default: it follows the account, which is how signing in is noticed
      if (mine && mine.id !== home.id) {
        storeHome(mine, false)
        // A link that names a place decides what is shown; the home area still follows
        if (!addressNamesPlace()) resetTo(mine)
      } else {
        setRegion(home)
      }
    } else if (!stored) {
      // First seen on this device
      const first = mine ?? listedArea(guess, list)
      if (first) storeHome(first, false)
      else setRegion(null)
    } else {
      // What was stored is not offered to this visitor (an admin who chose a hidden
      // area and signed out, or an area since removed). This is the one case where
      // signing out moves anything: the filters, towns, venues, map narrowing and
      // saved map view all go to the replacement, so nothing of the old area is
      // left. The replacement is guessed from the default centre, not from the map
      // view the old area left behind.
      const replacement = mine ?? listedArea(await fetchNearest(DEFAULT_MAP_CENTRE), list)
      if (run !== loads) return
      if (replacement) {
        storeHome(replacement, false)
        resetTo(replacement)
      } else {
        unsaved.value = null
        try {
          localStorage.removeItem(HOME_KEY)
        } catch {
          // Storage can be unavailable
        }
        setRegion(null)
      }
    }
  }

  /**
   * Make an area this device's home area, as the person's own choice. Resets the
   * home page's location filters to it. False when nothing changed.
   */
  function setHomeArea(slug: string): boolean {
    return moveHome(slug, true)
  }

  /**
   * The account's area was just saved as this one (the "Choose your area" step,
   * settings). The device goes to it and the list looks there, but it stays a
   * default, so the device still follows the account: a change made on another
   * device, or someone else signing in here, moves it again.
   */
  function followAccountArea(slug: string): boolean {
    return moveHome(slug, false)
  }

  function moveHome(slug: string, chosen: boolean): boolean {
    const area = areas.value.find(a => a.slug === slug)
    if (!area) return false
    const before = readHome()
    storeHome(area, chosen)
    const reset = resetTo(area)
    return reset || before?.slug !== area.slug || before.chosen !== chosen
  }

  /** "Change area" in the footer. */
  function choose(area: Area): boolean {
    return setHomeArea(listedArea(area, areas.value)?.slug ?? '')
  }

  return {
    areas,
    current,
    canChange,
    picks,
    load,
    choose,
    setHomeArea,
    followAccountArea,
  }
}
