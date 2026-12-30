import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick, ref, type Ref } from 'vue'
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
const session: { loggedIn: Ref<boolean>, user: Ref<{ id: string } | null> } = { loggedIn: ref(false), user: ref(null) }
vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
  if (!store.has(key)) store.set(key, ref(init?.()))
  return store.get(key)
})
const path = ref('/')
let page: { name: string, params: Record<string, string> } = { name: 'index', params: {} }
vi.stubGlobal('useRoute', () => ({ get query() { return query }, ...page, get fullPath() { return path.value } }))
vi.stubGlobal('useFavorites', () => ({ favorites: ref({ artists: [], venues: [], genres: [] }), loaded: ref(false) }))
vi.stubGlobal('useUserSession', () => session)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts', defaultAreaSlug: 'pioneer-valley' } }))
vi.stubGlobal('useCurrentRegion', useCurrentRegion)
vi.stubGlobal('useEventFilters', useEventFilters)

// A stand-in for the server. Every request is recorded so a write would show up.
let server: { regions: unknown[] | Error, signedInRegions?: unknown[], accountRegion: { id: string } | null, nearest: unknown, here: { located: boolean, region: unknown } | Error }
let requests: Array<{ url: string, method: string, params?: Record<string, number> }> = []
let hold: Promise<void> | null = null
let holdNearest: Promise<void> | null = null
let holdHere: Promise<void> | null = null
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
  if (url === '/api/regions/here') {
    if (holdHere) await holdHere
    if (server.here instanceof Error) throw server.here
    return server.here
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
const home = () => {
  const stored = JSON.parse(localStorage.getItem('area') ?? 'null')
  return stored && { slug: stored.slug, chosen: stored.chosen }
}
const storeHome = (slug: string, chosen: boolean) => localStorage.setItem('area', JSON.stringify({ slug, chosen }))
const signIn = (accountRegion: { id: string } | null) => {
  session.loggedIn.value = true
  session.user = ref({ id: 'someone' })
  server.accountRegion = accountRegion
}
const MAP_VIEW = '{"north":1,"south":0,"east":1,"west":0}'
const browsingBoston = { datePreset: 'weekend', selectedRegions: ['boston'], selectedCities: ['Cambridge'], selectedVenueIds: ['v1'] }

beforeEach(() => {
  store.clear()
  localStorage.clear()
  query = {}
  page = { name: 'index', params: {} }
  window.history.replaceState(null, '', '/')
  path.value = '/'
  session.loggedIn.value = false
  session.user = ref(null)
  server = { regions: [boston, valley, upstate], accountRegion: null, nearest: valley, here: { located: false, region: null } }
  requests = []
  hold = null
  holdNearest = null
  holdHere = null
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
    const { filters: shown, mapNarrows } = useEventFilters()
    shown.value = { ...shown.value, mapArea: { kind: 'bounds', south: 40, west: -74, north: 41, east: -73 } }
    const { current, picks, load } = useArea()

    await load()

    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    expect(useEventFilters().filters.value).toMatchObject({ datePreset: 'weekend', selectedRegions: ['pioneer-valley'], selectedCities: [], selectedVenueIds: [] })
    expect(mapNarrows.value).toBe(false)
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
    const { onMapArea } = useEventFilters()
    const onMap = [{ id: 'v1', slug: 'a', latitude: 42.36, longitude: -71.06 }, { id: 'v2', slug: 'b', latitude: 1, longitude: 1 }]
    onMapArea({ kind: 'near', lat: 42.36, lng: -71.06, miles: 10 }, onMap)
    onMapArea({ kind: 'bounds', south: 42, west: -72, north: 43, east: -71 }, onMap)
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

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('finding a new visitor', () => {
  const near = (region: unknown) => { server.here = { located: true, region } }
  const california = () => near(null)

  it('opens on the area near them, and says it is a guess', async () => {
    near(boston)
    const { current, note, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: false })
    expect(note.value).toBe('near')
    // The site's default is not looked up as well
    expect(requests.some(r => r.url === '/api/regions/nearest')).toBe(false)
  })

  it('opens on the default for someone too far from every area, and says so', async () => {
    california()
    const { current, note, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(note.value).toBe('far')
  })

  it.each([
    ['cannot be placed', () => {}],
    ['the lookup fails', () => { server.here = new Error('down') }],
    ['the area found is not in their list', () => near(hidden)],
  ])('opens on the default when they %s', async (_name, arrange) => {
    arrange()
    const { current, note, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(note.value).toBe('near')
  })

  it('says so again on the next visit, without asking again, until they choose or dismiss it', async () => {
    near(boston)
    await useArea().load()
    requests = []
    store.clear()
    await useArea().load()
    expect(useArea().note.value).toBe('near')
    expect(requests.some(r => r.url === '/api/regions/here')).toBe(false)

    useArea().dismissNote()
    expect(useArea().note.value).toBeNull()
    store.clear()
    await useArea().load()
    expect(useArea().note.value).toBeNull()
    expect(home()).toEqual({ slug: 'boston', chosen: false })
  })

  it('says nothing once they choose an area', async () => {
    near(boston)
    const { note, load, choose } = useArea()
    await load()
    choose(boston)
    expect(note.value).toBeNull()
  })

  it('says nothing to someone signed in, whose account has an area', async () => {
    near(boston)
    signIn({ id: 'r3' })
    const { current, note, load } = useArea()
    await load()
    expect(current.value).toEqual(upstate)
    expect(note.value).toBeNull()
  })

  it('goes by the map they left when there is one, and tells them when they are near another area', async () => {
    near(boston)
    localStorage.setItem('mapBounds', MAP_VIEW)
    const { current, note, load } = useArea()
    await load()
    await settle()
    expect(current.value).toEqual(valley)
    expect(note.value).toBe('near')
  })

  it('keeps an area chosen while the default was still being looked up', async () => {
    near(hidden)
    let release!: () => void
    holdNearest = new Promise(resolve => (release = resolve))
    const { areas, current, load, choose } = useArea()
    const loading = load()
    await settle()
    expect(areas.value.length).toBe(3)
    choose(upstate)
    release()
    await loading
    expect(current.value).toEqual(upstate)
    expect(home()).toEqual({ slug: 'upstate', chosen: true })
  })
})

describe('an area chosen in another tab while this one was still looking', () => {
  it.each([
    ['on a first visit', () => { server.here = { located: true, region: hidden } }],
    ['when the stored area is no longer offered', () => storeHome('nyc', false)],
  ])('is shown in this tab too, %s', async (_name, arrange) => {
    arrange()
    let release!: () => void
    holdNearest = new Promise(resolve => (release = resolve))
    const { current, load } = useArea()
    const loading = load()
    await settle()
    storeHome('boston', true)
    release()
    await loading
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: true })
  })
})

describe('opening a link from an email', () => {
  const near = (region: unknown) => { server.here = { located: true, region } }

  it('opens a new device on the area the email was for, not the one their connection looks near', async () => {
    near(boston)
    query = { area: 'pioneer-valley' }
    const { current, note, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    // An email can be forwarded, so the way to change it is still offered
    expect(note.value).toBe('near')
  })

  it('corrects an earlier guess, and the list goes with it', async () => {
    storeHome('boston', false)
    saveFilters({ datePreset: 'weekend', selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] })
    openHomePage()
    query = { area: 'pioneer-valley' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(savedFilters()).toMatchObject({ datePreset: 'weekend', selectedRegions: ['pioneer-valley'] })
  })

  it('never moves an area the person picked', async () => {
    storeHome('boston', true)
    query = { area: 'pioneer-valley' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: true })
  })

  it('does not bring back a note they dismissed when the area is already right', async () => {
    localStorage.setItem('area', JSON.stringify({ slug: 'pioneer-valley', chosen: false, note: 'done' }))
    query = { area: 'pioneer-valley' }
    const { note, load } = useArea()
    await load()
    expect(note.value).toBeNull()
  })

  it('goes by the account, not the link, for someone signed in', async () => {
    signIn({ id: 'r2' })
    query = { area: 'pioneer-valley' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
  })

  it('leaves what the list shows alone when the link names a place as well', async () => {
    storeHome('boston', false)
    saveFilters({ selectedRegions: ['upstate'] })
    openHomePage()
    query = { area: 'pioneer-valley', regions: 'upstate' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(savedFilters().selectedRegions).toEqual(['upstate'])
  })

  it('ignores an area that is not in the list', async () => {
    near(boston)
    query = { area: 'nyc' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
  })

  it('replaces an area no longer offered', async () => {
    storeHome('nyc', true)
    query = { area: 'boston' }
    const { current, note, load } = useArea()
    await load()
    expect(current.value).toEqual(boston)
    expect(note.value).toBe('near')
  })

  describe('on the address', () => {
    const at = (url: string) => {
      window.history.replaceState({ current: url, position: 1 }, '', url)
      query = Object.fromEntries(new URL(url, 'https://x.test').searchParams)
    }

    it('is taken off once used, so a copied link does not pass it on, keeping what the page has put there since', async () => {
      at('/?area=pioneer-valley')
      const loading = useArea().load()
      // The home page writes its filters without the router
      window.history.replaceState(window.history.state, '', '/?area=pioneer-valley&regions=pioneer-valley&q=jazz#list')
      await loading
      expect(window.location.pathname + window.location.search + window.location.hash).toBe('/?regions=pioneer-valley&q=jazz#list')
      // Going back to this page must not bring it back
      expect(window.history.state).toEqual({ current: '/', position: 1 })
    })

    it('is taken off again when a page is gone back to with it, without being applied', async () => {
      const { current, setHomeArea, start } = useArea()
      const stop = start()
      await vi.waitFor(() => expect(current.value).toEqual(valley))
      await vi.waitFor(() => expect(useArea().listed.value).not.toBeNull())
      setHomeArea('upstate')
      at('/events/a-show?area=boston')
      path.value = '/events/a-show?area=boston'
      await nextTick()
      expect(window.location.pathname + window.location.search).toBe('/events/a-show')
      expect(current.value).toEqual(upstate)
      stop()
    })

    it('is used once: signing out later on the same page does not apply it again', async () => {
      at('/events/a-show?area=pioneer-valley')
      signIn({ id: 'r2' })
      const { current, load } = useArea()
      await load()
      session.loggedIn.value = false
      await load()
      expect(current.value).toEqual(boston)
    })
  })

  it.each([
    ['an area', { selectedRegions: ['upstate'] }],
    ['an area beside the guess', { selectedRegions: ['boston', 'upstate'] }],
    ['a town', { selectedRegions: ['boston'], selectedCities: ['Cambridge'] }],
    ['a venue', { selectedRegions: ['boston'], selectedVenueIds: ['v1'] }],
  ])('leaves %s picked in the filters on an earlier visit', async (_name, picked) => {
    storeHome('boston', false)
    saveFilters(picked)
    query = { area: 'pioneer-valley' }
    const { current, load } = useArea()
    await load()
    expect(current.value).toEqual(valley)
    expect(savedFilters()).toMatchObject(picked)
  })

  it('still uses it when the list only loads the second time and the address has changed since', async () => {
    vi.useFakeTimers()
    try {
      near(boston)
      server.regions = new Error('down')
      query = { area: 'pioneer-valley' }
      const { current, load } = useArea()
      await load()
      query = {}
      server.regions = [boston, valley, upstate]
      await vi.advanceTimersByTimeAsync(3000)
      expect(current.value).toEqual(valley)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a first visit that opens an event', () => {
  it('asks with the event, whose area is the better guess', async () => {
    page = { name: 'events-slug', params: { slug: 'a-show' } }
    server.here = { located: true, region: valley }
    const { current, note, load } = useArea()
    await load()
    expect(requests.find(r => r.url === '/api/regions/here')!.params).toEqual({ event: 'a-show' })
    expect(current.value).toEqual(valley)
    expect(note.value).toBe('near')
  })

  it('asks without one from any other page', async () => {
    page = { name: 'venues-slug', params: { slug: 'iron-horse' } }
    await useArea().load()
    expect(requests.find(r => r.url === '/api/regions/here')!.params).toBeUndefined()
  })
})

describe('someone given the default before visitors were looked up', () => {
  beforeEach(() => storeHome('pioneer-valley', false))

  it.each([
    ['nearer another area', { located: true, region: boston }, 'near'],
    ['far from every area', { located: true, region: null }, 'far'],
    ['near the area they have', { located: true, region: valley }, null],
    ['somewhere unknown', { located: false, region: null }, null],
  ])('is told when %s, and is never moved', async (_name, here, expected) => {
    server.here = here
    const { current, note, load } = useArea()
    await load()
    await settle()
    expect(current.value).toEqual(valley)
    expect(note.value).toBe(expected)
  })

  it('is not looked up when they chose their area', async () => {
    storeHome('pioneer-valley', true)
    server.here = { located: true, region: boston }
    const { note, load } = useArea()
    await load()
    await settle()
    expect(note.value).toBeNull()
    expect(requests.some(r => r.url === '/api/regions/here')).toBe(false)
  })

  it('does not undo a choice made while it was looking', async () => {
    server.here = { located: true, region: boston }
    const { load, choose, note } = useArea()
    const loading = load().then(() => { choose(upstate) })
    await loading
    await settle()
    expect(home()).toEqual({ slug: 'upstate', chosen: true })
    expect(note.value).toBeNull()
  })
})

describe('someone told there is nothing near them', () => {
  const farAway = () => localStorage.setItem('area', JSON.stringify({ slug: 'pioneer-valley', chosen: false, note: 'far' }))

  it.each([
    ['an area has opened near them', { located: true, region: boston }, 'near'],
    ['they are now near the area shown', { located: true, region: valley }, null],
    ['they are still far away', { located: true, region: null }, 'far'],
    ['it is not known where they are', { located: false, region: null }, 'far'],
  ])('is looked up again on the next visit: %s', async (_name, here, expected) => {
    farAway()
    server.here = here
    const { current, note, load } = useArea()
    await load()
    await settle()
    expect(current.value).toEqual(valley)
    expect(note.value).toBe(expected)
  })
})

describe('someone whose area came from their account', () => {
  const signOut = () => { session.loggedIn.value = false }

  it.each([
    ['on a new device', () => {}],
    ['on a device with a default', () => storeHome('pioneer-valley', false)],
    ['on a device already on that area', () => storeHome('boston', false)],
  ])('is not asked about it after signing out, %s', async (_name, arrange) => {
    arrange()
    server.here = { located: true, region: valley }
    signIn({ id: 'r2' })
    await useArea().load()
    signOut()
    await useArea().load()
    await settle()
    expect(home()).toEqual({ slug: 'boston', chosen: false })
    expect(useArea().note.value).toBeNull()
  })

  it('nor after saving it in their settings', async () => {
    server.here = { located: true, region: valley }
    signIn(null)
    await useArea().load()
    useArea().followAccountArea('boston')
    signOut()
    await useArea().load()
    await settle()
    expect(useArea().note.value).toBeNull()
  })
})

describe('dismissing the note', () => {
  it('works in a tab left open while an area was chosen in another, and leaves that choice', async () => {
    server.here = { located: true, region: boston }
    const { note, load, dismissNote } = useArea()
    await load()
    expect(note.value).toBe('near')
    storeHome('upstate', true)
    dismissNote()
    expect(note.value).toBeNull()
    expect(home()).toEqual({ slug: 'upstate', chosen: true })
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
    const { filters } = useEventFilters()
    const mapArea = { kind: 'near' as const, lat: 42.3, lng: -72.6, miles: 10 }
    filters.value = { ...filters.value, mapArea }
    const before = filters.value
    signIn({ id: 'r1' })
    storeHome('pioneer-valley', false)
    await useArea().load()
    expect(filters.value).toBe(before)
    expect(filters.value.mapArea).toEqual(mapArea)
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
    const { filters, mapNarrows } = useEventFilters()
    filters.value = { ...filters.value, mapArea: { kind: 'bounds', south: 42, west: -73, north: 43, east: -72 } }

    expect(choose(boston)).toBe(true)

    expect(current.value).toEqual(boston)
    expect(home()).toEqual({ slug: 'boston', chosen: true })
    expect(filters.value).toMatchObject({ datePreset: 'weekend', selectedGenres: ['folk'], selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] })
    expect(mapNarrows.value).toBe(false)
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
    expect(Object.keys(useArea()).sort()).toEqual(['areaPending', 'areaSlug', 'areas', 'canChange', 'choose', 'current', 'dismissNote', 'followAccountArea', 'listed', 'load', 'note', 'picks', 'refresh', 'setHomeArea', 'start'])
  })
})

// Lets the answers that are ready be used, without moving the clock
const answered = () => vi.advanceTimersByTimeAsync(0)

describe('the area pages show while the home area is being worked out', () => {
  afterEach(() => vi.useRealTimers())

  const hang = () => {
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    return release
  }

  it('is the stored home area at once, before any lookup has answered', async () => {
    storeHome('boston', true)
    const release = hang()
    const { areaSlug, current, load } = useArea()
    const loading = load()
    expect(areaSlug.value).toBe('boston')
    expect(current.value).toBeNull()
    release()
    await loading
    expect(areaSlug.value).toBe('boston')
    expect(current.value).toEqual(boston)
  })

  it('on a first visit is nothing for a moment, then the site\'s default area, never no area', async () => {
    vi.useFakeTimers()
    hang()
    const { areaSlug, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(1499)
    expect(areaSlug.value).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(areaSlug.value).toBe('pioneer-valley')
    expect(home()).toBeNull()
  })

  it('on a first visit is the area found as soon as it is found', async () => {
    server.nearest = boston
    const { areaSlug, load } = useArea()
    await load()
    expect(areaSlug.value).toBe('boston')
  })

  it('is the default area straight away when the lookups fail, without waiting out the moment', async () => {
    server.regions = new Error('down')
    server.nearest = null
    const { areaSlug, load } = useArea()
    await load()
    expect(areaSlug.value).toBe('pioneer-valley')
  })

  it('is the stored area even when the list could not be loaded, and the default with nothing stored', async () => {
    storeHome('upstate', true)
    server.regions = new Error('down')
    const { areaSlug, current, load } = useArea()
    await load()
    expect(areaSlug.value).toBe('upstate')
    expect(current.value).toBeNull()
  })
})

describe('a slow answer', () => {
  afterEach(() => vi.useRealTimers())

  it('is used when it arrives, exactly as one on time would have been', async () => {
    vi.useFakeTimers()
    server.nearest = boston
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { areaSlug, areas, current, listed, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(6000)
    expect(areaSlug.value).toBe('pioneer-valley')
    expect(listed.value).toBeNull()

    release()
    await answered()

    expect(areas.value.map(a => a.slug)).toEqual(['boston', 'pioneer-valley', 'upstate'])
    expect(current.value).toEqual(boston)
    expect(areaSlug.value).toBe('boston')
    expect(listed.value).toEqual(['boston', 'pioneer-valley', 'upstate'])
    expect(home()).toEqual({ slug: 'boston', chosen: false })
  })

  it('replaces a stored home area the list turns out not to have, with the full reset', async () => {
    vi.useFakeTimers()
    storeHome('nyc', true)
    saveFilters({ selectedRegions: ['nyc'], selectedCities: ['Brooklyn'] })
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { areaSlug, current, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(6000)
    expect(areaSlug.value).toBe('nyc')
    expect(savedFilters().selectedRegions).toEqual(['nyc'])

    release()
    await answered()

    expect(current.value).toEqual(valley)
    expect(areaSlug.value).toBe('pioneer-valley')
    expect(savedFilters()).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedCities: [] })
  })

  it('is not used when it belongs to a load from before someone signed out', async () => {
    vi.useFakeTimers()
    signIn(null)
    server.signedInRegions = [boston, valley, hidden]
    storeHome('nyc', true)
    let releaseAdmin!: () => void
    hold = new Promise(resolve => (releaseAdmin = resolve))
    const { areas, current, listed, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(6000)

    session.loggedIn.value = false
    server.regions = new Error('down')
    hold = null
    load()
    await answered()
    releaseAdmin()
    await answered()

    expect(areas.value).toEqual([])
    expect(current.value).toBeNull()
    expect(listed.value).toBeNull()
  })
})

describe('the list this visitor was given', () => {
  it('is not given out until the home area has been settled against it', async () => {
    storeHome('nyc', true)
    let release!: () => void
    holdNearest = new Promise(resolve => (release = resolve))
    const { areas, listed, load } = useArea()
    const loading = load()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(areas.value.length).toBe(3)
    expect(listed.value).toBeNull()
    release()
    await loading
    expect(listed.value).toEqual(['boston', 'pioneer-valley', 'upstate'])
  })

  it('is not given out when it could not be loaded', async () => {
    server.regions = new Error('down')
    const { listed, load } = useArea()
    await load()
    expect(listed.value).toBeNull()
  })

  it('is not given out from the moment someone signs in or out until theirs has loaded', async () => {
    signIn(null)
    server.signedInRegions = [boston, valley, hidden]
    const { listed, load } = useArea()
    await load()
    expect(listed.value).toEqual(['boston', 'pioneer-valley', 'nyc'])

    // Signed out, and the header has not started the next load yet
    session.loggedIn.value = false
    expect(listed.value).toBeNull()

    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const loading = load()
    expect(listed.value).toBeNull()
    release()
    await loading
    expect(listed.value).toEqual(['boston', 'pioneer-valley', 'upstate'])
  })
})

describe('a list that could not be loaded', () => {
  afterEach(() => vi.useRealTimers())
  const listRequests = () => requests.filter(r => r.url === '/api/regions').length

  it('is asked for once more after a short delay, and used', async () => {
    vi.useFakeTimers()
    storeHome('boston', true)
    server.regions = new Error('down')
    const { current, listed, load } = useArea()
    await load()
    expect(listed.value).toBeNull()
    server.regions = [boston, valley, upstate]

    await vi.advanceTimersByTimeAsync(2999)
    expect(listRequests()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)

    expect(listRequests()).toBe(2)
    expect(current.value).toEqual(boston)
    expect(listed.value).toEqual(['boston', 'pioneer-valley', 'upstate'])
  })

  it('is not asked for over and over on its own', async () => {
    vi.useFakeTimers()
    server.regions = new Error('down')
    await useArea().load()
    await vi.advanceTimersByTimeAsync(60000)
    expect(listRequests()).toBe(2)
  })

  it('is asked for again when the visitor comes back to the tab or moves to another page', async () => {
    vi.useFakeTimers()
    server.regions = new Error('down')
    const { current, start } = useArea()
    const stop = start()
    await vi.advanceTimersByTimeAsync(60000)
    expect(listRequests()).toBe(2)

    document.dispatchEvent(new Event('visibilitychange'))
    await answered()
    expect(listRequests()).toBe(3)

    path.value = '/venues'
    await nextTick()
    await answered()
    expect(listRequests()).toBe(4)

    server.regions = [boston, valley, upstate]
    path.value = '/'
    await nextTick()
    await answered()
    expect(current.value).toEqual(valley)

    // With the list in hand there is nothing to ask again
    path.value = '/venues'
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    await answered()
    expect(listRequests()).toBe(5)
    stop()
  })

  it('is not asked for again while an answer is still on its way', async () => {
    vi.useFakeTimers()
    hold = new Promise(() => {})
    const { refresh, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(6000)
    refresh()
    refresh()
    expect(listRequests()).toBe(1)
  })
})

describe('what the header starts', () => {
  it('works out the home area, and again when someone signs in or out', async () => {
    const { current, start } = useArea()
    const stop = start()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(current.value).toEqual(valley)

    signIn({ id: 'r2' })
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(current.value).toEqual(boston)

    stop()
    const before = requests.length
    session.loggedIn.value = false
    path.value = '/elsewhere'
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(requests.length).toBe(before)
  })
})

describe('the area pages ask for when the list is known and holds no home area', () => {
  it('is the site\'s default area when the list has it', async () => {
    server.nearest = hidden
    const { areaSlug, current, load } = useArea()
    await load()
    expect(current.value).toBeNull()
    expect(areaSlug.value).toBe('pioneer-valley')
  })

  it('is the first listed area when the list does not have the default', async () => {
    server.regions = [boston, upstate]
    server.nearest = null
    const { areaSlug, load } = useArea()
    await load()
    expect(areaSlug.value).toBe('boston')
  })

  it('follows the device\'s home area as it is stored, replaced and removed', async () => {
    const { areaSlug, setHomeArea, load } = useArea()
    await load()
    expect(areaSlug.value).toBe('pioneer-valley')
    setHomeArea('upstate')
    expect(areaSlug.value).toBe('upstate')

    // The list is gone and so is what was on screen: the stored slug still answers
    server.regions = new Error('down')
    session.loggedIn.value = true
    await load()
    expect(areaSlug.value).toBe('upstate')

    // Changed in another tab meanwhile: the next load reads it again
    storeHome('boston', true)
    await load()
    expect(areaSlug.value).toBe('boston')

    // Stored but no longer offered, and nothing listed can replace it
    server.regions = [upstate]
    server.nearest = null
    storeHome('nyc', true)
    await load()
    expect(home()).toBeNull()
    server.regions = new Error('down')
    session.loggedIn.value = false
    await load()
    expect(areaSlug.value).toBe('pioneer-valley')
  })
})

describe('whether the area is still being worked out', () => {
  afterEach(() => vi.useRealTimers())

  it('is so on a first visit until an area is found or the short wait is over', async () => {
    vi.useFakeTimers()
    hold = new Promise(() => {})
    const { areaPending, load } = useArea()
    expect(areaPending.value).toBe(true)
    load()
    await vi.advanceTimersByTimeAsync(1499)
    expect(areaPending.value).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(areaPending.value).toBe(false)
  })

  it('is over, with no area at all, when nothing can be found and no default is set', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts', defaultAreaSlug: '' } }))
    server.regions = new Error('down')
    server.nearest = null
    const { areaPending, areaSlug, load } = useArea()
    await load()
    expect(areaSlug.value).toBeNull()
    expect(areaPending.value).toBe(false)
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts', defaultAreaSlug: 'pioneer-valley' } }))
  })
})

describe('an answer that comes after the person has acted on where the list looks', () => {
  afterEach(() => vi.useRealTimers())

  const pickedTowns = () => {
    const f = useEventFilters()
    f.setField('selectedRegions', ['boston'])
    f.setField('selectedCities', ['Cambridge', 'Somerville'])
    return f
  }

  it('from the retried list does not reset their filters to the account\'s area, though the home area still follows it', async () => {
    vi.useFakeTimers()
    signIn({ id: 'r1' })
    storeHome('boston', false)
    server.regions = new Error('down')
    openHomePage()
    const { current, picks, load } = useArea()
    await load()
    const f = pickedTowns()
    localStorage.setItem('mapBounds', MAP_VIEW)

    server.regions = [boston, valley, upstate]
    await vi.advanceTimersByTimeAsync(3000)

    expect(current.value).toEqual(valley)
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    expect(f.filters.value).toMatchObject({ selectedRegions: ['boston'], selectedCities: ['Cambridge', 'Somerville'] })
    expect(localStorage.getItem('mapBounds')).toBe(MAP_VIEW)
    expect(picks.value).toBe(0)
  })

  it('replacing a home area no longer offered does not reset their filters either', async () => {
    vi.useFakeTimers()
    storeHome('nyc', true)
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    openHomePage()
    const { current, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(2000)
    const f = pickedTowns()

    release()
    await answered()

    expect(current.value).toEqual(valley)
    expect(f.filters.value).toMatchObject({ selectedRegions: ['boston'], selectedCities: ['Cambridge', 'Somerville'] })
  })

  it('does reset them for the next person: signing in or out starts a new visit', async () => {
    signIn(null)
    server.signedInRegions = [boston, valley, hidden]
    storeHome('nyc', true)
    openHomePage()
    const { load } = useArea()
    await load()
    const f = useEventFilters()
    f.setField('selectedRegions', ['nyc'])
    f.setField('selectedCities', ['Brooklyn'])

    session.loggedIn.value = false
    await load()

    expect(f.filters.value).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedCities: [] })
  })

  it('their own change of area still resets the filters', async () => {
    openHomePage()
    const { setHomeArea, load } = useArea()
    await load()
    const f = pickedTowns()
    setHomeArea('upstate')
    expect(f.filters.value).toMatchObject({ selectedRegions: ['upstate'], selectedCities: [] })
  })
})

describe('asking again for a list that could not be loaded', () => {
  afterEach(() => vi.useRealTimers())
  const listRequests = () => requests.filter(r => r.url === '/api/regions').length

  it('gives up on a request that has stalled, after a while, so it does not block asking again', async () => {
    vi.useFakeTimers()
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { current, refresh, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(9999)
    refresh()
    expect(listRequests()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    hold = null
    refresh()
    expect(listRequests()).toBe(2)
    await answered()
    expect(current.value).toEqual(valley)

    // The stalled one answers at last: it is no longer the latest, and changes nothing
    server.nearest = boston
    release()
    await answered()
    expect(current.value).toEqual(valley)
  })

  it('honours a stalled request that answers while it is still the latest', async () => {
    vi.useFakeTimers()
    let release!: () => void
    hold = new Promise(resolve => (release = resolve))
    const { current, load } = useArea()
    load()
    await vi.advanceTimersByTimeAsync(60000)
    release()
    await answered()
    expect(current.value).toEqual(valley)
  })

  it('does not make the automatic second try after a newer load has started', async () => {
    vi.useFakeTimers()
    server.regions = new Error('down')
    const { load } = useArea()
    await load()
    await vi.advanceTimersByTimeAsync(1000)
    server.regions = [boston, valley, upstate]
    await load()
    const before = listRequests()
    await vi.advanceTimersByTimeAsync(5000)
    expect(listRequests()).toBe(before)
  })

  it('makes the automatic second try again for a later failure, once a list has been loaded in between', async () => {
    vi.useFakeTimers()
    server.regions = new Error('down')
    const { load } = useArea()
    await load()
    server.regions = [boston, valley, upstate]
    await vi.advanceTimersByTimeAsync(3000)
    expect(listRequests()).toBe(2)

    signIn(null)
    server.regions = new Error('down')
    await load()
    expect(listRequests()).toBe(3)
    await vi.advanceTimersByTimeAsync(3000)
    expect(listRequests()).toBe(4)
  })

  it('makes it again for the next person after it was used up for the last', async () => {
    vi.useFakeTimers()
    server.regions = new Error('down')
    const { load } = useArea()
    await load()
    await vi.advanceTimersByTimeAsync(3000)
    expect(listRequests()).toBe(2)

    signIn(null)
    await load()
    expect(listRequests()).toBe(3)
    await vi.advanceTimersByTimeAsync(3000)
    expect(listRequests()).toBe(4)
  })

  it('asks for the next person\'s list even though the last person\'s was in hand', async () => {
    const { refresh, load } = useArea()
    await load()
    signIn(null)
    server.regions = new Error('down')
    await load()
    const before = listRequests()
    refresh()
    expect(listRequests()).toBe(before + 1)
  })

  it('does not ask when the tab is hidden, and stops asking altogether when the header goes', async () => {
    vi.useFakeTimers()
    server.regions = new Error('down')
    const { start } = useArea()
    const stop = start()
    await vi.advanceTimersByTimeAsync(60000)
    const before = listRequests()

    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await answered()
    expect(listRequests()).toBe(before)
    state.mockRestore()

    stop()
    document.dispatchEvent(new Event('visibilitychange'))
    path.value = '/somewhere'
    await nextTick()
    await answered()
    expect(listRequests()).toBe(before)
  })
})

describe('the home area stored on the device', () => {
  it('is read again by each load, not remembered from the first', async () => {
    storeHome('boston', true)
    const { areaSlug, load } = useArea()
    await load()
    expect(areaSlug.value).toBe('boston')

    storeHome('upstate', true)
    server.regions = new Error('down')
    signIn(null)
    await load()
    expect(areaSlug.value).toBe('upstate')
  })
})

describe('the list of areas this visitor may see', () => {
  const as = (role: string | null) => {
    (session as { user?: unknown }).user = ref(role ? { role } : null)
  }
  afterEach(() => {
    delete (session as { user?: unknown }).user
  })

  it.each([['ADMIN', true], ['MODERATOR', true], ['USER', false], [null, false]] as const)(
    'for role %s has the group of venues with no area: %s', async (role, has) => {
      as(role)
      const { listed, load } = useArea()
      await load()
      expect(listed.value!.includes('other')).toBe(has)
      expect(listed.value![0]).not.toBe('other')
    })
})

describe('the area asked for when the list could not be loaded', () => {
  it('is the nearest area found, on a first visit', async () => {
    server.regions = new Error('down')
    server.nearest = boston
    const { areaSlug, current, load } = useArea()
    await load()
    expect(current.value).toBeNull()
    expect(areaSlug.value).toBe('boston')
  })
})

describe('a map narrowing when the person signed in changes', () => {
  const DRAGGED = { mapBounds: '42.25,-72.7,42.4,-72.55' }
  const dragged = { kind: 'bounds', south: 42.25, west: -72.7, north: 42.4, east: -72.55 }
  const mapArea = () => useEventFilters().filters.value.mapArea

  it('the next person, with the same area as the last: the last person\'s narrowing goes', async () => {
    storeHome('pioneer-valley', false)
    saveFilters({ selectedRegions: ['pioneer-valley'], mapArea: DRAGGED })
    const { load } = useArea()
    await load()
    openHomePage()
    expect(mapArea()).toEqual(dragged)

    signIn({ id: 'r1' })
    await load()

    expect(mapArea()).toBeNull()
    expect(savedFilters().mapArea).toBeNull()
    expect(useEventFilters().filters.value.selectedRegions).toEqual(['pioneer-valley'])
  })

  it('the same with a home area the last person chose', async () => {
    storeHome('pioneer-valley', true)
    saveFilters({ selectedRegions: ['pioneer-valley'], mapArea: DRAGGED })
    const { load } = useArea()
    await load()
    openHomePage()
    signIn({ id: 'r2' })
    await load()
    expect(mapArea()).toBeNull()
    expect(savedFilters().mapArea).toBeNull()
  })

  it('a map link, then signing in the ordinary way: the narrowing goes, moved or not', async () => {
    storeHome('boston', false)
    query = { mapBounds: '42,-73,42.9,-72.3' }
    const { load } = useArea()
    await load()
    openHomePage()
    expect(mapArea()).toMatchObject({ kind: 'bounds', south: 42 })

    // To the sign-in page and back: the address no longer carries the link
    query = {}
    signIn({ id: 'r1' })
    await load()

    expect(mapArea()).toBeNull()
    expect(savedFilters().mapArea).toBeNull()
    expect(useEventFilters().filters.value.selectedRegions).toEqual(['pioneer-valley'])
  })

  it('a reloaded page whose address carries the last person\'s area and narrowing, then a sign-in in place: the narrowing goes', async () => {
    storeHome('boston', false)
    query = { regions: 'boston', ...DRAGGED }
    const { load } = useArea()
    await load()
    openHomePage()
    expect(mapArea()).toEqual(dragged)

    signIn({ id: 'r1' })
    await load()

    expect(mapArea()).toBeNull()
    expect(savedFilters()?.mapArea ?? null).toBeNull()
    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
  })

  it('signing out removes it too', async () => {
    storeHome('pioneer-valley', false)
    saveFilters({ selectedRegions: ['pioneer-valley'], mapArea: DRAGGED })
    signIn({ id: 'r1' })
    const { load } = useArea()
    await load()
    openHomePage()
    session.loggedIn.value = false
    session.user = ref(null)
    await load()
    expect(mapArea()).toBeNull()
  })

  it('a stored home that is no longer offered takes the narrowing with it, link or not, with nobody signing in or out', async () => {
    storeHome('nyc', false)
    query = { mapBounds: '40.5,-74.2,40.9,-73.7' }
    openHomePage()
    expect(mapArea()).not.toBeNull()
    const { load } = useArea()

    await load()

    expect(home()).toEqual({ slug: 'pioneer-valley', chosen: false })
    expect(mapArea()).toBeNull()
    expect(savedFilters().mapArea).toBeNull()
    expect(useEventFilters().filters.value.selectedRegions).toEqual(['pioneer-valley'])
  })

  it('a map link opened by someone already signed in, whose area is not the device\'s default, keeps its narrowing while the area follows the account', async () => {
    storeHome('boston', false)
    query = { mapBounds: '42,-73,42.9,-72.3' }
    signIn({ id: 'r1' })
    openHomePage()
    await useArea().load()
    expect(mapArea()).toMatchObject({ kind: 'bounds', south: 42 })
    expect(useEventFilters().filters.value.selectedRegions).toEqual(['pioneer-valley'])
  })
})
