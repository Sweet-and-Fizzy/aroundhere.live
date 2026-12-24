import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { useArea } from '../useArea'
import { useCurrentRegion } from '../useCurrentRegion'
import { useEventFilters } from '../useEventFilters'

const valley = { id: 'r1', name: 'the Pioneer Valley', slug: 'pioneer-valley', centroidLat: 42.32, centroidLng: -72.63, defaultRadius: 25 }
const boston = { id: 'r2', name: 'Boston', slug: 'boston', centroidLat: 42.36, centroidLng: -71.06, defaultRadius: 15 }
const upstate = { id: 'r3', name: 'Upstate', slug: 'upstate', centroidLat: null, centroidLng: null, defaultRadius: 25 }
const hidden = { id: 'r7', name: 'New York City', slug: 'nyc' }

// The Nuxt auto-imports, with the real composables behind them
const store = new Map<string, Ref>()
let query: Record<string, string> = {}
const session = { loggedIn: ref(false) }
vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
  if (!store.has(key)) store.set(key, ref(init?.()))
  return store.get(key)
})
vi.stubGlobal('useRoute', () => ({ query }))
vi.stubGlobal('useFavorites', () => ({ favorites: ref({ artists: [], venues: [], genres: [] }), loaded: ref(false) }))
vi.stubGlobal('useUserSession', () => session)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts' } }))
vi.stubGlobal('useCurrentRegion', useCurrentRegion)
vi.stubGlobal('useEventFilters', useEventFilters)

// A stand-in for the server. Every request is recorded so a write would show up.
let server: { regions: unknown[] | Error, signedInRegions?: unknown[], accountRegion: { id: string } | null, nearest: unknown }
let requests: Array<{ url: string, method: string, params?: Record<string, number> }> = []
let hold: Promise<void> | null = null
let holdNearest: Promise<void> | null = null
vi.stubGlobal('$fetch', async (url: string, opts: { method?: string, params?: Record<string, number> } = {}) => {
  requests.push({ url, method: opts.method ?? 'GET', params: opts.params })
  const signedIn = session.loggedIn.value
  if (hold) await hold
  if (url === '/api/regions') {
    if (server.regions instanceof Error) throw server.regions
    return { regions: signedIn && server.signedInRegions ? server.signedInRegions : server.regions }
  }
  if (url === '/api/user/preferences') {
    if (!signedIn) throw new Error('401')
    return { region: server.accountRegion }
  }
  if (url === '/api/regions/nearest') {
    if (holdNearest) await holdNearest
    return { region: server.nearest, distance: 1 }
  }
  throw new Error(`unexpected request ${url}`)
})

const savedFilters = () => JSON.parse(localStorage.getItem('eventFilters') ?? 'null')
const saveFilters = (filters: Record<string, unknown>) => localStorage.setItem('eventFilters', JSON.stringify(filters))
const openHomePage = () => useEventFilters().restore([])
const home = () => JSON.parse(localStorage.getItem('area') ?? 'null')
const storeHome = (slug: string, chosen: boolean) => localStorage.setItem('area', JSON.stringify({ slug, chosen }))
const signIn = (accountRegion: { id: string } | null) => {
  session.loggedIn.value = true
  server.accountRegion = accountRegion
}
const MAP_VIEW = '{"north":1,"south":0,"east":1,"west":0}'
const browsingBoston = { datePreset: 'weekend', selectedRegions: ['boston'], selectedCities: ['Cambridge'], selectedVenueIds: ['v1'] }

beforeEach(() => {
  store.clear()
  localStorage.clear()
  query = {}
  session.loggedIn.value = false
  server = { regions: [boston, valley, upstate], accountRegion: null, nearest: valley }
  requests = []
  hold = null
  holdNearest = null
  useCurrentRegion().setRegion(null)
})

describe('the stored home area', () => {
  it('is what every page shows, whatever the account, the filters, the address or the map say', async () => {
    storeHome('upstate', true)
    localStorage.setItem('mapBounds', MAP_VIEW)
    saveFilters({ selectedRegions: ['boston'] })
    query = { regions: 'boston' }
    signIn({ id: 'r1' })
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: true })
    expect(requests.some(r => r.url === '/api/regions/nearest')).toBe(false)
  })

  it('is replaced when it is no longer in the list, with a full reset to the replacement', async () => {
    // An admin who chose a hidden area, now signed out
    storeHome('nyc', true)
    saveFilters({ datePreset: 'weekend', selectedRegions: ['nyc'], selectedCities: ['Brooklyn'], selectedVenueIds: ['v1'] })
    localStorage.setItem('mapBounds', JSON.stringify({ north: 41, south: 40, east: -73, west: -74 }))
    openHomePage()
    const { mapFilteredVenueIds } = useEventFilters()
    mapFilteredVenueIds.value = ['v1']
    const { current, picks, load } = useArea()

    await load()

    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    expect(useEventFilters().filters.value).toMatchObject({ datePreset: 'weekend', selectedRegions: ['pioneer-valley'], selectedCities: [], selectedVenueIds: [] })
    expect(mapFilteredVenueIds.value).toBeNull()
    const view = JSON.parse(localStorage.getItem('mapBounds')!)
    expect((view.north + view.south) / 2).toBeCloseTo(valley.centroidLat, 6)
    expect(picks.value).toBe(1)
    // The replacement is guessed from the default centre, not the map view the old area left
    expect(requests.filter(r => r.url === '/api/regions/nearest').map(r => r.params)).toEqual([{ lat: 42.32, lng: -72.63 }])
  })

  it('is replaced by the account\'s area when there is one', async () => {
    storeHome('nyc', true)
    signIn({ id: 'r2' })
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: false })
    expect(savedFilters().selectedRegions).toEqual(['boston'])
  })

  it('leaves no unlisted area on screen when nothing listed can replace it', async () => {
    signIn(null)
    server.signedInRegions = [boston, valley, hidden]
    storeHome('nyc', true)
    const { current, load } = useArea()
    await load()
    expect(useCurrentRegion().region.value).toMatchObject({ slug: 'nyc' })
    session.loggedIn.value = false
    server.nearest = hidden
    await load()
    expect(useCurrentRegion().region.value).toBeNull()
    expect(current.value).toBeNull()
    expect(home()).toBeNull()
  })

  it('stops being named when it leaves the list and nothing listed can replace it', async () => {
    storeHome('upstate', true)
    const { load } = useArea()
    await load()
    expect(useCurrentRegion().regionName.value).toBe('Upstate')
    server.regions = [boston, valley]
    server.nearest = null
    await load()
    expect(useCurrentRegion().region.value).toBeNull()
    expect(home()).toBeNull()
  })

  it('is not replaced by a load that was overtaken while it looked for the replacement', async () => {
    storeHome('nyc', true)
    let release!: () => void
    holdNearest = new Promise(resolve => (release = resolve))
    const { current, load } = useArea()
    const overtaken = load()
    await new Promise(resolve => setTimeout(resolve, 0))
    storeHome('boston', true)
    await load()
    release()
    await overtaken
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: true })
  })

  it('is used even when the list could not be loaded, and nothing is removed', async () => {
    storeHome('boston', false)
    server.regions = new Error('down')
    const { current, areas, canChange, load } = useArea()
    await load()
    expect(home()).toEqual({ slug: 'boston', chosen: false })
    // The home page's default selection goes by this, not by a guess
    expect(useCurrentRegion().regionSlug.value).toBe('boston')
    expect(useCurrentRegion().regionName.value).toBe('Western Massachusetts')
    expect(requests.some(r => r.url === '/api/regions/nearest')).toBe(false)
    expect(areas.value).toEqual([])
    expect(current.value).toBeNull()
    expect(canChange.value).toBe(false)
  })

  it('treats a value it cannot read as none', async () => {
    localStorage.setItem('area', 'boston')
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })
})

describe('the first value on a device with none', () => {
  it('is the account\'s area for someone signed in, stored as a default', async () => {
    signIn({ id: 'r2' })
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: false })
  })

  it('is not an account area the list does not have', async () => {
    signIn(hidden)
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })

  it('is otherwise the guess from the default centre, stored as a default', async () => {
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    expect(requests.filter(r => r.url === '/api/regions/nearest').map(r => r.params)).toEqual([{ lat: 42.32, lng: -72.63 }])
  })

  it('guesses from the saved map position when there is one', async () => {
    localStorage.setItem('mapBounds', JSON.stringify({ north: 43, south: 42, east: -71, west: -72 }))
    await useArea().load()
    expect(requests.filter(r => r.url === '/api/regions/nearest').map(r => r.params)).toEqual([{ lat: 42.5, lng: -71.5 }])
  })

  it('does not come from the saved filters or the address', async () => {
    saveFilters({ selectedRegions: ['boston'] })
    query = { regions: 'upstate' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
  })

  it('does not change later when the map has been moved', async () => {
    const { current, load } = useArea()
    await load()
    server.nearest = boston
    localStorage.setItem('mapBounds', JSON.stringify({ north: 43, south: 42, east: -71, west: -72 }))
    const { onMapCenterChanged, onMapVisibleVenues } = useEventFilters()
    onMapCenterChanged({ lat: 42.36, lng: -71.06, radius: 10 }, [])
    onMapCenterChanged({ lat: 42.36, lng: -71.06, radius: 'view' }, [])
    onMapVisibleVenues(['v1'], [{ id: 'v1', slug: 'a', latitude: 1, longitude: 1 }, { id: 'v2', slug: 'b', latitude: 1, longitude: 1 }])
    expect(current.value).toEqual(valley)
    expect(requests.filter(r => r.url === '/api/regions/nearest').length).toBe(1)
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })

  it('is not shown to pages until it has settled', async () => {
    signIn({ id: 'r2' })
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const loading = useArea().load()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(useCurrentRegion().loaded.value).toBe(false)
    release()
    await loading
    expect(useCurrentRegion().region.value).toMatchObject({ slug: 'boston' })
  })

  it('stores nothing when the guess is not in the list', async () => {
    server.nearest = hidden
    const { current, load } = useArea()
    await load()
    expect(current.value).toBeNull()
    expect(home()).toBeNull()
  })

  it('stores nothing when the list could not be loaded, and shows the guess for now', async () => {
    saveFilters(browsingBoston)
    const before = localStorage.getItem('eventFilters')
    server.regions = new Error('down')
    await useArea().load()
    expect(home()).toBeNull()
    expect(useCurrentRegion().regionSlug.value).toBe('pioneer-valley')
    // Not checked against a list, so not named
    expect(useCurrentRegion().regionName.value).toBe('Western Massachusetts')
    expect(localStorage.getItem('eventFilters')).toBe(before)
  })
})

describe('loading a page never changes what the home page shows', () => {
  it.each([
    ['signed in with a chosen area and the account on another', () => { signIn({ id: 'r1' }); storeHome('upstate', true) }],
    ['signed in on a device with nothing stored', () => signIn({ id: 'r1' })],
    ['signed in with the default already the account\'s area', () => { signIn({ id: 'r1' }); storeHome('pioneer-valley', false) }],
    ['signed out with a default', () => storeHome('pioneer-valley', false)],
    ['signed out with nothing stored', () => {}],
    ['arriving at an address that names an area', () => { query = { regions: 'upstate' } }],
  ])('%s', async (_name, arrange) => {
    saveFilters(browsingBoston)
    localStorage.setItem('mapBounds', MAP_VIEW)
    const before = localStorage.getItem('eventFilters')
    arrange()
    const { picks, load } = useArea()
    await load()
    expect(localStorage.getItem('eventFilters')).toBe(before)
    expect(localStorage.getItem('mapBounds')).toBe(MAP_VIEW)
    expect(picks.value).toBe(0)
  })

  it('with the home page open: the list and the map narrowing stay', async () => {
    saveFilters(browsingBoston)
    openHomePage()
    const { filters, mapFilteredVenueIds, mapCenter } = useEventFilters()
    const before = filters.value
    mapFilteredVenueIds.value = ['v1']
    mapCenter.value = { lat: 42.3, lng: -72.6, radius: 10 }
    signIn({ id: 'r1' })
    storeHome('pioneer-valley', false)
    await useArea().load()
    expect(filters.value).toBe(before)
    expect(mapFilteredVenueIds.value).toEqual(['v1'])
    expect(mapCenter.value).toEqual({ lat: 42.3, lng: -72.6, radius: 10 })
  })

  it('the home page\'s own default then selects the home area when no area, town or venue is chosen', async () => {
    signIn({ id: 'r2' })
    const { current, load } = useArea()
    await load()
    openHomePage()
    const { filters, autoSelectRegion } = useEventFilters()
    autoSelectRegion(current.value?.slug)
    expect(filters.value.selectedRegions).toEqual(['boston'])
  })

  it('saved filters naming an area that is not listed are left as they are, and feed nothing', async () => {
    storeHome('pioneer-valley', false)
    saveFilters({ selectedRegions: ['nyc', 'other', 'boston'], selectedCities: ['Cambridge'] })
    const before = localStorage.getItem('eventFilters')
    const { current, load } = useArea()
    await load()
    expect(localStorage.getItem('eventFilters')).toBe(before)
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })
})

describe('signing in, by any route', () => {
  it('moves a device on a default to the account\'s area and resets the location filters', async () => {
    saveFilters(browsingBoston)
    localStorage.setItem('mapBounds', MAP_VIEW)
    const { current, picks, load } = useArea()
    await load()
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })

    // A full page load after signing in: nothing but state says it happened
    signIn({ id: 'r3' })
    await load()

    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: false })
    expect(savedFilters()).toMatchObject({ datePreset: 'weekend', selectedRegions: ['upstate'], selectedCities: [], selectedVenueIds: [] })
    expect(picks.value).toBe(1)
  })

  it('does not reset the filters again on the next load', async () => {
    storeHome('pioneer-valley', false)
    signIn({ id: 'r2' })
    const { current, picks, load } = useArea()
    await load()
    expect(savedFilters().selectedRegions).toEqual(['boston'])

    saveFilters({ selectedRegions: ['upstate'], selectedCities: ['Albany'] })
    const before = localStorage.getItem('eventFilters')
    await load()

    expect(localStorage.getItem('eventFilters')).toBe(before)
    expect(current.value).toEqual(boston)
    expect(picks.value).toBe(1)
  })

  it('moves nothing on a device whose area was chosen', async () => {
    storeHome('pioneer-valley', true)
    saveFilters(browsingBoston)
    const before = localStorage.getItem('eventFilters')
    signIn({ id: 'r3' })
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: true })
    expect(localStorage.getItem('eventFilters')).toBe(before)
  })

  it('moves nothing for an account with no area, or one the list does not have', async () => {
    storeHome('pioneer-valley', false)
    const { current, load } = useArea()
    signIn(null)
    await load()
    signIn(hidden)
    await load()
    expect(current.value).toEqual(valley)
    expect(savedFilters()).toBeNull()
  })

  it.each([
    ['an area', { regions: 'boston' }],
    ['a town', { cities: 'Cambridge' }],
    ['a venue', { venues: 'iron-horse' }],
  ])('still follows the account but leaves the list alone when the address names %s', async (_name, address) => {
    storeHome('pioneer-valley', false)
    saveFilters(browsingBoston)
    localStorage.setItem('mapBounds', MAP_VIEW)
    const before = localStorage.getItem('eventFilters')
    query = address
    signIn({ id: 'r3' })
    const { current, picks, load } = useArea()
    await load()
    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: false })
    expect(localStorage.getItem('eventFilters')).toBe(before)
    expect(localStorage.getItem('mapBounds')).toBe(MAP_VIEW)
    expect(picks.value).toBe(0)
  })

  it('does not undo a choice made while it was still loading', async () => {
    storeHome('pioneer-valley', false)
    signIn({ id: 'r2' })
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { current, load } = useArea()
    const loading = load()
    // Chosen meanwhile, in another tab say
    storeHome('upstate', true)
    release()
    await loading
    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: true })
    expect(localStorage.getItem('eventFilters')).toBeNull()
  })

  it('moves nothing on signing out', async () => {
    storeHome('pioneer-valley', false)
    signIn({ id: 'r2' })
    const { current, load } = useArea()
    await load()
    const filters = localStorage.getItem('eventFilters')
    session.loggedIn.value = false
    await load()
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: false })
    expect(localStorage.getItem('eventFilters')).toBe(filters)
  })
})

describe('nothing of the last person\'s stays on screen', () => {
  const adminOnHidden = async () => {
    signIn(null)
    server.signedInRegions = [boston, valley, hidden]
    storeHome('nyc', true)
    await useArea().load()
    expect(useCurrentRegion().regionName.value).toBe('New York City')
  }

  it('while the load after signing out is on its way', async () => {
    await adminOnHidden()
    session.loggedIn.value = false
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { areas, current, load } = useArea()
    const loading = load()
    expect(useCurrentRegion().regionName.value).toBe('Western Massachusetts')
    expect(areas.value).toEqual([])
    expect(current.value).toBeNull()
    release()
    await loading
    expect(current.value).toEqual(valley)
  })

  it('when the list cannot be loaded after signing out', async () => {
    await adminOnHidden()
    session.loggedIn.value = false
    server.regions = new Error('down')
    const { areas, current, load } = useArea()
    await load()
    expect(areas.value).toEqual([])
    expect(current.value).toBeNull()
    expect(useCurrentRegion().region.value).toBeNull()
    // Nothing could be checked, so nothing is removed
    expect(home()).toEqual({ slug: 'nyc', chosen: true })
  })

  it('but a list that fails with the same person keeps what was already shown', async () => {
    storeHome('boston', true)
    const { areas, current, load } = useArea()
    await load()
    server.regions = new Error('down')
    await load()
    expect(areas.value.map(a => a.slug)).toEqual(['boston', 'pioneer-valley', 'upstate'])
    expect(current.value).toEqual(boston)
    expect(useCurrentRegion().regionName.value).toBe('Boston')
  })
})

describe('when the browser will not store anything', () => {
  it('keeps the chosen area for the session, through signing in and out', async () => {
    const { current, load, choose } = useArea()
    await load()
    const real = globalThis.localStorage
    const refuse = () => { throw new Error('storage is blocked') }
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse, clear: refuse })
    try {
      choose(boston)
      signIn({ id: 'r3' })
      await load()
      expect(current.value).toEqual(boston)
      session.loggedIn.value = false
      await load()
      expect(current.value).toEqual(boston)
    } finally {
      vi.stubGlobal('localStorage', real)
    }
  })
})

describe('reading the account', () => {
  it('only reads: nothing is ever written to the account', async () => {
    signIn({ id: 'r2' })
    const { load, choose, setHomeArea } = useArea()
    await load()
    choose(valley)
    setHomeArea('upstate')
    expect(requests.filter(r => r.method !== 'GET')).toEqual([])
  })

  it('does not ask for an account area when signed out', async () => {
    await useArea().load()
    expect(requests.some(r => r.url === '/api/user/preferences')).toBe(false)
  })

  it('keeps the list of the newest load when two overlap, so a signed-out visitor is not left with an admin\'s', async () => {
    signIn({ id: 'r7' })
    server.signedInRegions = [boston, valley, hidden]
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { areas, current, load } = useArea()
    const asAdmin = load()
    session.loggedIn.value = false
    hold = null
    await load()
    release()
    await asAdmin
    expect(areas.value.map(a => a.slug)).toEqual(['boston', 'pioneer-valley', 'upstate'])
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })
})

describe('changing the home area', () => {
  it('in the footer: stores it as chosen and resets the location, keeping the other filters', async () => {
    saveFilters({ datePreset: 'weekend', selectedGenres: ['folk'], selectedRegions: ['pioneer-valley', 'upstate'], selectedCities: ['Northampton'], selectedVenueIds: ['v1'] })
    const { current, picks, load, choose } = useArea()
    await load()
    openHomePage()
    const { filters, mapFilteredVenueIds } = useEventFilters()
    mapFilteredVenueIds.value = ['v1']

    expect(choose(boston)).toBe(true)

    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: true })
    expect(filters.value).toMatchObject({ datePreset: 'weekend', selectedGenres: ['folk'], selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] })
    expect(mapFilteredVenueIds.value).toBeNull()
    expect(picks.value).toBe(1)
    const view = JSON.parse(localStorage.getItem('mapBounds')!)
    expect((view.north + view.south) / 2).toBeCloseTo(boston.centroidLat, 6)
  })

  it('clears a town ticked with no area named', async () => {
    const { load, choose } = useArea()
    await load()
    openHomePage()
    const { filters } = useEventFilters()
    filters.value = { ...filters.value, selectedCities: ['Northampton'] }
    choose(boston)
    expect(filters.value).toMatchObject({ selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] })
  })

  it('through setHomeArea, as a choice made on this device', async () => {
    saveFilters(browsingBoston)
    const { current, load, setHomeArea } = useArea()
    await load()
    expect(setHomeArea('upstate')).toBe(true)
    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: true })
    expect(savedFilters()).toMatchObject({ datePreset: 'weekend', selectedRegions: ['upstate'], selectedCities: [], selectedVenueIds: [] })
  })

  it('through followAccountArea, when the account\'s area was just saved: the list moves, and the device keeps following the account', async () => {
    storeHome('boston', true)
    saveFilters(browsingBoston)
    const { current, load, followAccountArea } = useArea()
    await load()
    expect(followAccountArea('upstate')).toBe(true)
    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: false })
    expect(savedFilters()).toMatchObject({ datePreset: 'weekend', selectedRegions: ['upstate'], selectedCities: [], selectedVenueIds: [] })
    expect(followAccountArea('nyc')).toBe(false)
    expect(home()).toEqual({ slug: 'upstate', chosen: false })
  })

  it('to the area it already is brings the list back from browsing another', async () => {
    const { current, picks, load, choose } = useArea()
    await load()
    saveFilters(browsingBoston)
    expect(choose(valley)).toBe(true)
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: true })
    expect(savedFilters()).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedCities: [], selectedVenueIds: [] })
    expect(picks.value).toBe(1)
    const view = JSON.parse(localStorage.getItem('mapBounds')!)
    expect((view.north + view.south) / 2).toBeCloseTo(valley.centroidLat, 6)
  })

  it('to the area it already is does nothing when the location is already exactly that area', async () => {
    storeHome('pioneer-valley', true)
    saveFilters({ datePreset: 'today', selectedRegions: ['pioneer-valley'] })
    localStorage.setItem('mapBounds', MAP_VIEW)
    const before = localStorage.getItem('eventFilters')
    const { picks, load, choose } = useArea()
    await load()
    expect(choose(valley)).toBe(false)
    expect(localStorage.getItem('eventFilters')).toBe(before)
    expect(localStorage.getItem('mapBounds')).toBe(MAP_VIEW)
    expect(picks.value).toBe(0)
  })

  it('survives the resets that clear the map view', async () => {
    const { current, load, choose } = useArea()
    await load()
    choose(boston)
    useEventFilters().resetFilters()
    useEventFilters().clearFiltersKeepSearch()
    expect(localStorage.getItem('mapBounds')).toBeNull()
    await load()
    expect(current.value).toEqual(boston)
  })

  it('sticks for an area with no centre, leaving the map view as it was', async () => {
    const { current, load, choose } = useArea()
    await load()
    choose(upstate)
    expect(localStorage.getItem('mapBounds')).toBeNull()
    await load()
    expect(current.value).toEqual(upstate)
  })

  it('refuses an area that is not in the list', async () => {
    const { current, load, choose, setHomeArea } = useArea()
    await load()
    expect(choose(hidden)).toBe(false)
    expect(setHomeArea('nyc')).toBe(false)
    expect(setHomeArea('other')).toBe(false)
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    expect(savedFilters()).toBeNull()
  })

  it('offers a change only when there is another area', async () => {
    const { canChange, load } = useArea()
    await load()
    expect(canChange.value).toBe(true)
    server.regions = [valley]
    await load()
    expect(canChange.value).toBe(false)
  })

  it('never shows a shared area the list does not have', async () => {
    const { current, load } = useArea()
    await load()
    useCurrentRegion().setRegion(hidden)
    expect(current.value).toBeNull()
  })
})

describe('browsing is not choosing', () => {
  it('ticking areas under Where leaves the home area alone', async () => {
    const { current, load } = useArea()
    await load()
    openHomePage()
    const { filters } = useEventFilters()
    filters.value = { ...filters.value, selectedRegions: ['boston'] }
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })

  it('offers nothing for filters to feed the home area with', () => {
    expect(Object.keys(useArea()).sort()).toEqual(['areas', 'canChange', 'choose', 'current', 'followAccountArea', 'load', 'picks', 'setHomeArea'])
  })
})
