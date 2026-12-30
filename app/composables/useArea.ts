/**
 * The device's home area, shared by every page.
 *
 * It is stored on the device and is what the home page opens on when its
 * filters name no place, and what the venues page and the footer show. (The
 * playlist page keeps its own choice of region, defaulting to this one.) It is
 * chosen in the footer's "Change area" (or by setHomeArea). Until then it is a
 * default: the account's area for someone signed in, else the region nearest
 * the visitor when the device was first seen (by the map position saved then, or
 * by the event they opened or roughly where they are), else the site's own. `note` says
 * when it was a guess. A link in an email names its reader's area (`?area=`), which
 * replaces any default on a device not signed in, but never an area the person chose.
 *
 * Changing it resets where the home page list looks. Nothing flows the other
 * way: filters, addresses and maps never change the home area, loading a page
 * never changes the filters, and nothing here writes to the account.
 *
 * An area is only named once it has been found in the list this visitor was
 * given; until then pages fall back to the site's default name.
 *
 * Pages do not wait for the lookups. `areaSlug` is the area to show meanwhile:
 * the stored home area at once, or on a first visit the site's default area
 * after a short wait. The lookups have no time limit: an answer is used whenever
 * it arrives, unless a newer load has started since.
 */
import { computed, watch } from 'vue'
import { areaChoices, areaMapView, DEFAULT_MAP_CENTRE, HOLDING_AREA_SLUG, listedArea, savedMapCentre, type Area, type AreaNote } from '../lib/area'
import { parseFiltersFromQuery } from '../lib/eventFilters'

// { slug, chosen, note }: chosen once the person has picked it, false while it is a
// default. The note is what to tell someone not signed in about a default, or 'done'
// when there is nothing to say: they dismissed it, it is right, or it is their
// account's area. A default with no note is from before visitors were looked up.
const HOME_KEY = 'area'
// The map view every map on the site opens with (VenueMap's persist key)
const MAP_BOUNDS_KEY = 'mapBounds'

interface StoredHome {
  slug: string
  chosen: boolean
  note?: AreaNote | 'done'
}

// How long pages wait for the home area on a first visit before showing the
// site's default area. A device with a stored home area never waits.
const FIRST_VISIT_WAIT_MS = 1500
// A list that could not be loaded is asked for once more after this long
const RETRY_DELAY_MS = 3000
// A load that has not answered in this long no longer stops the list being asked
// for again. Its answer is still used if nothing newer has started by then.
const STALLED_AFTER_MS = 10000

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
    const { slug, chosen, note } = value as Record<string, unknown>
    if (typeof slug !== 'string' || !slug) return null
    return { slug, chosen: chosen === true, ...(note === 'near' || note === 'far' || note === 'done' ? { note } : {}) }
  } catch {
    return null
  }
}

export function useArea() {
  const config = useRuntimeConfig()
  const { region, setRegion } = useCurrentRegion()
  const { loggedIn, user } = useUserSession()
  const { resetLocation, newVisit, dropMapNarrowing } = useEventFilters()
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

  // The list has been loaded for this person and the home area settled against it
  const checked = useState('area-checked', () => false)
  // The stored home area's slug, known before any lookup has answered
  const storedSlug = useState<string | null>('area-stored-slug', () => null)
  // The first visit's wait is over: with no area found, the default is shown
  const waited = useState('area-waited', () => false)
  // When the load now on its way started; null with none
  const busySince = useState<number | null>('area-busy-since', () => null)
  // The one automatic second try for a list that could not be loaded has been used
  const retried = useState('area-retried', () => false)
  // The area named by the email whose link was opened. Kept until it can be checked
  // against the list: the page may rewrite its address before then.
  const emailed = useState<string | null>('area-emailed', () => null)
  // It is read once: the router's own copy of the address keeps it for as long as the page is open
  const emailRead = useState('area-email-read', () => false)

  const readHome = (): StoredHome | null => unsaved.value ?? parseHome(read(HOME_KEY))

  // What was stored about the guess, for the area on screen
  const storedNote = useState<StoredHome['note'] | null>('area-note', () => null)
  // What to tell this visitor about their area. An account has an area of its own.
  const note = computed<AreaNote | null>(() =>
    loggedIn.value || !storedNote.value || storedNote.value === 'done' ? null : storedNote.value)

  // The area to show. Null until the list has it, so one the list lacks is never named.
  const current = computed(() => listedArea(region.value, areas.value))
  const canChange = computed(() => areas.value.length > 1)
  // The slugs of the list, once it is known to be this visitor's: null while a
  // load is on its way, when the list could not be loaded, and from the moment
  // someone signs in or out until their own list has arrived
  // The holding area is never in the list; the server gives it to those who see
  // hidden areas (accessFor in server/utils/region-visibility.ts), so for them it
  // counts as listed, last.
  const seesHolding = computed(() => {
    const role = (user?.value as { role?: string } | null | undefined)?.role
    return role === 'ADMIN' || role === 'MODERATOR'
  })
  const listed = computed(() => checked.value && loadedSignedIn.value === loggedIn.value && areas.value.length > 0
    ? [...areas.value.map(a => a.slug), ...(seesHolding.value ? [HOLDING_AREA_SLUG] : [])]
    : null)
  // The area pages show and ask for by slug when the filters name no place.
  // Only the home area found in the list is ever shown by name or saved; the rest
  // are for requests alone (the server refuses a slug this visitor may not see):
  // the stored home area before it is checked, the site's default after a first
  // visit's short wait, and, with the list known and no home area in it, the
  // default if listed or else the first listed area. Null when none can be found.
  const defaultSlug = (config.public.defaultAreaSlug as string | undefined) || null
  const areaSlug = computed(() => {
    if (current.value) return current.value.slug
    if (listed.value) return defaultSlug && listed.value.includes(defaultSlug) ? defaultSlug : listed.value[0]!
    return region.value?.slug ?? storedSlug.value ?? (waited.value ? defaultSlug : null)
  })
  // A first visit's short wait for the area is still running
  const areaPending = computed(() => !waited.value)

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

  // Where this visitor is: near an area, near none, or not known. Given the event
  // they opened, its area unless they are far from it.
  async function fetchHere(openedEvent?: string): Promise<{ located: boolean, region: { id: string, slug: string } | null }> {
    try {
      return await $fetch<{ located: boolean, region: Area | null }>('/api/regions/here', openedEvent ? { params: { event: openedEvent } } : {})
    } catch {
      return { located: false, region: null }
    }
  }

  // For a device with no area: the one to open on, and what to say about it
  async function firstGuess(): Promise<{ area: { id: string } | null, note?: AreaNote }> {
    const left = savedMapCentre(read(MAP_BOUNDS_KEY))
    if (left) return { area: await fetchNearest(left) }
    const slug = route.name === 'events-slug' ? route.params.slug : undefined
    const here = await fetchHere(typeof slug === 'string' ? slug : undefined)
    if (here.region) return { area: here.region, note: 'near' }
    return { area: await fetchNearest(DEFAULT_MAP_CENTRE), note: here.located ? 'far' : 'near' }
  }

  function storeHome(area: Area, chosen: boolean, note?: StoredHome['note']) {
    const home: StoredHome = { slug: area.slug, chosen, ...(note ? { note } : {}) }
    unsaved.value = write(HOME_KEY, JSON.stringify(home)) ? null : home
    storedNote.value = note ?? null
    setRegion(area)
  }

  /** The person has read the note about their area and wants it gone. */
  function dismissNote() {
    storedNote.value = 'done'
    // Not over an area chosen in another tab since
    const home = readHome()
    if (home && !home.chosen && current.value?.slug === home.slug) storeHome(current.value, false, 'done')
  }

  // Someone given the site's default before visitors were looked up may be nowhere
  // near it. They are told, and never moved: it may be what they come here for.
  // Someone told there is nothing near them is looked up again, as areas open.
  const worthChecking = (home: StoredHome | null): home is StoredHome =>
    !!home && !home.chosen && (!home.note || home.note === 'far')
  async function checkDefault(run: number) {
    if (loggedIn.value || !worthChecking(readHome())) return
    const here = await fetchHere()
    const home = readHome()
    if (run !== loads || !here.located || !worthChecking(home)) return
    if (current.value?.slug !== home.slug) return
    storeHome(current.value, false, !here.region ? 'far' : here.region.slug === home.slug ? 'done' : 'near')
  }

  // Whether the address the page was loaded with names an area, town or venue
  function addressNamesPlace(): boolean {
    const parsed = parseFiltersFromQuery(route.query)
    if (!parsed) return false
    const { selectedRegions, selectedCities, selectedVenueIds } = parsed.filters
    return [selectedRegions, selectedCities, selectedVenueIds, parsed.venueSlugs].some(list => list?.length)
  }

  // The list looks at the area alone, and maps open on it. False when both already
  // did, and when it is `automatic` (not the person's own change of area) and the
  // person has acted on where the list looks in this visit. With `onlyFrom`, also when
  // the list looks anywhere but at that area: they picked it on an earlier visit.
  function resetTo(area: Area, automatic = false, onlyFrom?: string): boolean {
    if (!resetLocation(area.slug, automatic, onlyFrom)) return false
    const view = areaMapView(area)
    if (view) write(MAP_BOUNDS_KEY, JSON.stringify(view))
    picks.value++
    return true
  }

  /**
   * Work out the home area. Run in the browser when a page is first loaded and
   * again when someone signs in or out. Pages are not held up by it (areaSlug).
   */
  async function load() {
    const run = ++loads
    busySince.value = Date.now()
    storedSlug.value = readHome()?.slug ?? null
    if (!emailRead.value) {
      emailRead.value = true
      if (typeof route.query.area === 'string') emailed.value = route.query.area
    }
    if (!waited.value) {
      setTimeout(() => {
        waited.value = true
      }, FIRST_VISIT_WAIT_MS)
    }
    const found = await findHome(run)
    if (run !== loads) return
    busySince.value = null
    waited.value = true
    checked.value = found
    if (found) {
      emailed.value = null
      tidyAddress()
    }
    // Nothing waits for this
    if (found) void checkDefault(run)
    if (!found && !retried.value) {
      retried.value = true
      setTimeout(() => {
        if (run === loads) load()
      }, RETRY_DELAY_MS)
    }
  }

  // Used, or no use. Off the address too, so that a link copied from there does not
  // take one person's area to another. Not through the router: that would scroll
  // the page to the top, cancel a link just pressed, and lose the filters the home
  // page has put in the address itself (persist in useEventFilters).
  function tidyAddress() {
    const without = (address: string) => {
      const url = new URL(address, window.location.origin)
      if (!url.searchParams.has('area')) return address
      url.searchParams.delete('area')
      return `${url.pathname}${url.search}${url.hash}`
    }
    const { pathname, search, hash } = window.location
    const here = `${pathname}${search}${hash}`
    if (without(here) === here) return
    // The router keeps the page's address here too, and puts it back on the way out
    const state = window.history.state as { current?: unknown } | null
    window.history.replaceState(typeof state?.current === 'string' ? { ...state, current: without(state.current) } : state, '', without(here))
  }

  /** Ask again for a list that could not be loaded. Nothing to do with one in hand or on its way. */
  function refresh() {
    if (checked.value) return
    if (busySince.value !== null && Date.now() - busySince.value < STALLED_AFTER_MS) return
    load()
  }

  /**
   * For the header, once per page load: work out the home area, again when
   * someone signs in or out, and ask again for a missing list when the visitor
   * comes back to the tab or moves to another page. Returns a function that stops it.
   */
  function start(): () => void {
    load()
    const stopSession = watch(loggedIn, () => load())
    const stopRoute = watch(() => route.fullPath, () => {
      // Back to a page left before it was tidied, or to one from signing in
      if (checked.value) tidyAddress()
      refresh()
    })
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopSession()
      stopRoute()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }

  // True when the home area was settled against this visitor's list. A newer
  // load having started, or no list, is false.
  async function findHome(run: number): Promise<boolean> {
    // After signing in or out, what was held was the last person's: their list can
    // include areas this one may not see, so none of it stays up while this loads
    const personChanged = loadedSignedIn.value !== null && loadedSignedIn.value !== loggedIn.value
    loadedSignedIn.value = loggedIn.value
    if (personChanged) {
      areas.value = []
      setRegion(null)
      retried.value = false
      newVisit()
    }

    const [list, account, guess] = await Promise.all([
      fetchAreas(),
      loggedIn.value ? fetchAccountArea() : null,
      readHome() ? null : firstGuess(),
    ])
    if (run !== loads) return false
    // Read now, not before the requests: a choice made while they were on their
    // way is the one that stands
    const stored = readHome()

    // Without the list nothing can be checked, so nothing is stored or removed and
    // no area is named. For the same person the stored area still stands (and what
    // is on screen stays); with none, the guess does for this visit.
    if (list.length === 0) {
      if (personChanged) return false
      if (stored && region.value?.slug !== stored.slug) setRegion({ id: '', name: '', slug: stored.slug })
      if (!stored) setRegion(guess?.area ? { ...guess.area as Area, name: '' } : null)
      return false
    }
    areas.value = list

    // An account can hold an area that has since been hidden; it is not used
    const mine = listedArea(account, list)
    const home = list.find(a => a.slug === stored?.slug)
    storedNote.value = (home && stored?.note) || null

    const fromEmail = loggedIn.value ? undefined : list.find(a => a.slug === emailed.value)

    if (home && stored?.chosen) {
      setRegion(home)
    } else if (fromEmail && fromEmail.id !== home?.id && (home || !stored)) {
      // Still offered a change: an email can be passed on to someone elsewhere
      storeHome(fromEmail, false, 'near')
      if (home && !addressNamesPlace()) resetTo(fromEmail, true, home.slug)
    } else if (home) {
      // Still a default: it follows the account, which is how signing in is noticed
      if (mine && mine.id !== home.id) {
        storeHome(mine, false, 'done')
        // A link that names a place decides what is shown; the home area still follows
        if (!addressNamesPlace()) resetTo(mine, true)
      } else if (mine) {
        storeHome(home, false, 'done')
      } else {
        setRegion(home)
      }
    } else if (!stored) {
      // First seen on this device
      let guessed = listedArea(guess?.area, list)
      if (!mine && !guessed && guess?.note) {
        // An area near them that this list lacks: they get the site's own
        guessed = listedArea(await fetchNearest(DEFAULT_MAP_CENTRE), list)
        if (run !== loads) return false
        // Chosen while that was on its way, here or in another tab: go by that
        if (readHome()) return findHome(run)
      }
      const first = mine ?? guessed
      if (first) storeHome(first, false, mine ? 'done' : guess?.note)
      else setRegion(null)
    } else {
      // What was stored is not offered to this visitor (an admin who chose a hidden
      // area and signed out, or an area since removed). This is the one case where
      // signing out moves anything: the filters, towns, venues, map narrowing and
      // saved map view all go to the replacement, so nothing of the old area is
      // left. The replacement is guessed from the default centre, not from the map
      // view the old area left behind.
      const replacement = mine ?? fromEmail ?? listedArea(await fetchNearest(DEFAULT_MAP_CENTRE), list)
      if (run !== loads) return false
      if (readHome()?.slug !== stored.slug) return findHome(run)
      // The map narrowing goes whether or not there is a replacement to reset to
      dropMapNarrowing()
      if (replacement) {
        storeHome(replacement, false, mine ? 'done' : fromEmail ? 'near' : undefined)
        resetTo(replacement, true)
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
    return true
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
    storeHome(area, chosen, chosen ? undefined : 'done')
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
    listed,
    areaSlug,
    areaPending,
    note,
    dismissNote,
    load,
    refresh,
    start,
    choose,
    setHomeArea,
    followAccountArea,
  }
}
