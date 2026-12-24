import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick, ref, type Ref } from 'vue'
import { useArea } from '../useArea'
import { useCurrentRegion } from '../useCurrentRegion'
import { useEventFilters } from '../useEventFilters'
import { useEventListLoader } from '../useEventListLoader'
import type { EventFilters } from '../useEvents'

// The home page's list, start to finish: what it asks the server for and when,
// with the area lookups slow, failing, late, or changing hands.

const valley = { id: 'r1', name: 'the Pioneer Valley', slug: 'pioneer-valley', centroidLat: 42.32, centroidLng: -72.63, defaultRadius: 25 }
const boston = { id: 'r2', name: 'Boston', slug: 'boston', centroidLat: 42.36, centroidLng: -71.06, defaultRadius: 15 }
const upstate = { id: 'r3', name: 'Upstate', slug: 'upstate', centroidLat: 43.0, centroidLng: -75.0, defaultRadius: 40 }
const hidden = { id: 'r7', name: 'New York City', slug: 'nyc' }

const store = new Map<string, Ref>()
let query: Record<string, string> = {}
const session = { loggedIn: ref(false) }
vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
  if (!store.has(key)) store.set(key, ref(init?.()))
  return store.get(key)
})
vi.stubGlobal('useRoute', () => ({ query, fullPath: '/' }))
vi.stubGlobal('useFavorites', () => ({ favorites: ref({ artists: [], venues: [], genres: [] }), loaded: ref(false) }))
vi.stubGlobal('useUserSession', () => session)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts', defaultAreaSlug: 'pioneer-valley' } }))
vi.stubGlobal('useCurrentRegion', useCurrentRegion)
vi.stubGlobal('useEventFilters', useEventFilters)
vi.stubGlobal('useArea', useArea)

// A stand-in for the server's area lookups; each can be held back or made to fail
let server: { regions: unknown[] | Error, signedInRegions?: unknown[], accountRegion: { id: string } | null, nearest: unknown }
let held: Record<string, Promise<void>> = {}
function holdBack(url: string): () => void {
  let release!: () => void
  held[url] = new Promise(resolve => (release = resolve))
  return release
}
vi.stubGlobal('$fetch', async (url: string) => {
  const signedIn = session.loggedIn.value
  if (held[url]) await held[url]
  if (url === '/api/regions') {
    if (server.regions instanceof Error) throw server.regions
    return { regions: signedIn && server.signedInRegions ? server.signedInRegions : server.regions }
  }
  if (url === '/api/user/preferences') return { region: server.accountRegion }
  if (url === '/api/regions/nearest') return { region: server.nearest }
  throw new Error(`unexpected request ${url}`)
})

// The page's events, recording every request made for them
const venues = ref([{ id: 'v1', slug: 'iron-horse' }])
let asked: EventFilters[] = []
let searched: EventFilters[] = []
const events = ref<unknown[]>([])
const error = ref<string | null>(null)
const api = {
  error,
  fetchEvents: async (filters: EventFilters) => {
    asked.push(filters)
    events.value = [{ id: 'e1' }]
  },
  searchEvents: async (filters: EventFilters) => {
    searched.push(filters)
  },
}

const areasAsked = () => asked.map(f => f.regions)
const savedFilters = () => JSON.parse(localStorage.getItem('eventFilters') ?? 'null')
const saveFilters = (filters: Record<string, unknown>) => localStorage.setItem('eventFilters', JSON.stringify(filters))
const storeHome = (slug: string, chosen: boolean) => localStorage.setItem('area', JSON.stringify({ slug, chosen }))
// Lets answers that are ready, and the page's reaction to them, go through
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0)
  await nextTick()
  await vi.advanceTimersByTimeAsync(0)
}

let stopArea: (() => void) | undefined
let stopList: (() => void) | undefined
/** A hard load of the home page: the header starts the area, the page starts the list. */
function openHomePage() {
  stopArea = useArea().start()
  const loader = useEventListLoader(venues, api)
  loader.start()
  stopList = loader.stop
  return loader
}

beforeEach(() => {
  vi.useFakeTimers()
  store.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  query = {}
  session.loggedIn.value = false
  server = { regions: [boston, valley], accountRegion: null, nearest: valley }
  held = {}
  asked = []
  searched = []
  events.value = []
  error.value = null
  useCurrentRegion().setRegion(null)
})

afterEach(() => {
  stopArea?.()
  stopList?.()
  vi.useRealTimers()
})

describe('the first request for events is not held for lookups it does not need', () => {
  it('goes at once for the stored home area when no place is named, whatever the lookups are doing', async () => {
    storeHome('boston', true)
    session.loggedIn.value = true
    holdBack('/api/regions')
    holdBack('/api/user/preferences')
    const { waitingForArea } = openHomePage()
    expect(waitingForArea.value).toBe(false)
    expect(areasAsked()).toEqual([['boston']])
  })

  it('goes at once for the areas the filters name', async () => {
    saveFilters({ selectedRegions: ['boston'] })
    holdBack('/api/regions')
    holdBack('/api/regions/nearest')
    openHomePage()
    expect(areasAsked()).toEqual([['boston']])
  })

  it('goes at once for a town or venue the filters name', async () => {
    saveFilters({ selectedCities: ['Lenox'] })
    holdBack('/api/regions')
    openHomePage()
    expect(asked.map(f => f.cities)).toEqual([['Lenox']])
    expect(areasAsked()).toEqual([undefined])
  })

  it('on a first visit waits for the area, and asks for it alone', async () => {
    server.nearest = boston
    const { waitingForArea } = openHomePage()
    expect(waitingForArea.value).toBe(true)
    expect(asked).toEqual([])
    await settle()
    expect(waitingForArea.value).toBe(false)
    expect(areasAsked()).toEqual([['boston']])
    expect(savedFilters().selectedRegions).toEqual(['boston'])
    expect(window.location.search).toBe('?regions=boston')
  })

  it('on a first visit waits no longer than a moment, then asks for the default area, never for every area', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    const { waitingForArea } = openHomePage()
    await vi.advanceTimersByTimeAsync(1499)
    expect(asked).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(waitingForArea.value).toBe(false)
    expect(areasAsked()).toEqual([['pioneer-valley']])
    expect(savedFilters().selectedRegions).toEqual([])

    // The answer comes after all: the list moves to the area found, once
    release()
    await settle()
    expect(areasAsked()).toEqual([['pioneer-valley'], ['boston']])
    expect(savedFilters().selectedRegions).toEqual(['boston'])
  })

  it('does not ask while it waits, even when something else changes the filters', async () => {
    holdBack('/api/regions/nearest')
    openHomePage()
    const { filters } = useEventFilters()
    filters.value = { ...filters.value, datePreset: 'weekend' }
    await settle()
    expect(asked).toEqual([])
  })
})

describe('an area asked for before the home area is known', () => {
  const nothingSaved = () => {
    expect(savedFilters()?.selectedRegions ?? []).toEqual([])
    expect(useEventFilters().filters.value.selectedRegions).toEqual([])
    expect(window.location.search).toBe('')
  }

  it('from the device is asked for but not saved, shown in the address or selected', async () => {
    storeHome('boston', true)
    holdBack('/api/regions')
    openHomePage()
    await vi.advanceTimersByTimeAsync(8000)
    expect(areasAsked()).toEqual([['boston']])
    nothingSaved()
  })

  it('from the site\'s default is asked for but not saved, so a reload before the answer starts clean', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    openHomePage()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    expect(areasAsked()).toEqual([['pioneer-valley']])
    nothingSaved()

    // Reload: everything in memory goes, storage stays
    stopArea?.()
    stopList?.()
    store.clear()
    asked = []
    events.value = []
    openHomePage()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    nothingSaved()

    release()
    await settle()
    expect(areasAsked()).toEqual([['pioneer-valley'], ['boston']])
    expect(savedFilters().selectedRegions).toEqual(['boston'])
  })

  it('is asked for once when the home area turns out to be the same, and saved then', async () => {
    storeHome('boston', true)
    const release = holdBack('/api/regions')
    openHomePage()
    await settle()
    release()
    await settle()
    expect(areasAsked()).toEqual([['boston']])
    expect(savedFilters().selectedRegions).toEqual(['boston'])
    expect(window.location.search).toBe('?regions=boston')
  })

  it('is the first listed area when the list has neither a home area nor the default, and is not saved', async () => {
    server.regions = [boston, upstate]
    server.nearest = null
    openHomePage()
    await settle()
    expect(areasAsked()).toEqual([['boston']])
    nothingSaved()
  })

  it('stays the home area when another filter changes first', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    openHomePage()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    useEventFilters().setField('selectedGenres', ['folk'])
    await settle()
    expect(asked.at(-1)).toMatchObject({ regions: ['pioneer-valley'], genres: ['folk'] })
    expect(savedFilters().selectedRegions).toEqual([])

    release()
    await settle()
    expect(asked.at(-1)).toMatchObject({ regions: ['boston'], genres: ['folk'] })
    expect(savedFilters()).toMatchObject({ selectedRegions: ['boston'], selectedGenres: ['folk'] })
  })

  it('shows the page as it is with nothing to show, not loading, when no area can be found at all', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts', defaultAreaSlug: '' } }))
    server.regions = new Error('down')
    server.nearest = null
    const { waitingForArea } = openHomePage()
    expect(waitingForArea.value).toBe(true)
    await settle()
    expect(waitingForArea.value).toBe(false)
    expect(asked).toEqual([])

    // The list loads on the second try: the first listed area is asked for
    server.regions = [boston, valley]
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(areasAsked()).toEqual([['boston']])
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts', defaultAreaSlug: 'pioneer-valley' } }))
  })

  it('never goes out as a request for every area', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    openHomePage()
    useEventFilters().setField('datePreset', 'weekend')
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    release()
    await settle()
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every(f => f.regions?.length === 1)).toBe(true)
  })
})

describe('the home area is selected and saved only from this visitor\'s own list', () => {
  it('at once, on a return to the page with the home area already known', async () => {
    server.nearest = boston
    stopArea = useArea().start()
    await settle()
    const loader = useEventListLoader(venues, api)
    loader.start()
    stopList = loader.stop
    expect(areasAsked()).toEqual([['boston']])
    expect(savedFilters().selectedRegions).toEqual(['boston'])
  })

  it('at once in place of an unlisted area in a link, on a return to the page', async () => {
    stopArea = useArea().start()
    await settle()
    query = { regions: 'bogus' }
    const loader = useEventListLoader(venues, api)
    loader.start()
    stopList = loader.stop
    expect(areasAsked()).toEqual([['pioneer-valley']])
    expect(savedFilters().selectedRegions).toEqual(['pioneer-valley'])
  })

  it('not from the last person\'s, in the moment after they sign out', async () => {
    session.loggedIn.value = true
    server.signedInRegions = [boston, valley, hidden]
    storeHome('nyc', true)
    // The page's watchers first, the header's after: the order is not ours to choose
    const loader = useEventListLoader(venues, api)
    loader.start()
    stopList = loader.stop
    stopArea = useArea().start()
    await settle()
    const f = useEventFilters()
    expect(f.filters.value.selectedRegions).toEqual(['nyc'])

    f.resetFilters()
    server.regions = new Error('down')
    session.loggedIn.value = false
    await settle()

    expect(f.filters.value.selectedRegions).toEqual([])
    expect(savedFilters()?.selectedRegions ?? []).toEqual([])
  })

  it('and when their list has no home area, an unlisted area in a link gives way to a listed one for the request alone', async () => {
    store.set('event-filters-region-auto-selected', ref(true))
    server.regions = [boston, upstate]
    server.nearest = null
    query = { regions: 'bogus' }
    openHomePage()
    await settle()
    expect(areasAsked()).toEqual([['bogus'], ['boston']])
    expect(savedFilters().selectedRegions).toEqual([])
  })
})

describe('once the person has acted on where the list looks', () => {
  it('a late home area does not replace what they picked', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    openHomePage()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    const f = useEventFilters()
    f.setField('selectedCities', ['Amherst'])
    await settle()
    expect(asked.at(-1)).toMatchObject({ regions: undefined, cities: ['Amherst'] })

    release()
    await settle()
    expect(f.filters.value).toMatchObject({ selectedRegions: [], selectedCities: ['Amherst'] })
    expect(asked.at(-1)).toMatchObject({ regions: undefined, cities: ['Amherst'] })
  })

  it('ticking a town and unticking it before the home area is known ends on the home area, not every area', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    openHomePage()
    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    const f = useEventFilters()
    f.setField('selectedCities', ['Amherst'])
    await settle()
    f.setField('selectedCities', [])
    await settle()
    expect(areasAsked().at(-1)).toEqual(['pioneer-valley'])

    release()
    await settle()
    expect(f.filters.value.selectedRegions).toEqual(['boston'])
    expect(areasAsked().at(-1)).toEqual(['boston'])
    expect(asked.every(q => q.regions?.length === 1 || q.cities?.length === 1)).toBe(true)
  })

  it('clearing the place after the home area was selected shows every area, and it stays so', async () => {
    openHomePage()
    await settle()
    const f = useEventFilters()
    expect(f.filters.value.selectedRegions).toEqual(['pioneer-valley'])
    f.setField('selectedRegions', [])
    await settle()
    expect(areasAsked().at(-1)).toBeUndefined()
    session.loggedIn.value = true
    await settle()
    session.loggedIn.value = false
    await settle()
    expect(f.filters.value.selectedRegions).toEqual([])
  })

  it('a late list still takes away an area it does not have, and leaves what they picked', async () => {
    query = { regions: 'berkshires' }
    const release = holdBack('/api/regions')
    openHomePage()
    const f = useEventFilters()
    f.setField('selectedCities', ['Lenox'])
    await settle()
    release()
    await settle()
    expect(f.filters.value).toMatchObject({ selectedRegions: [], selectedCities: ['Lenox'] })
    expect(savedFilters()).toMatchObject({ selectedRegions: [], selectedCities: ['Lenox'] })
  })

  it('a late list takes away an area it does not have after only the map was touched, and the home area shows', async () => {
    query = { regions: 'nyc' }
    const release = holdBack('/api/regions')
    openHomePage()
    const f = useEventFilters()
    f.clearMapFilter()
    await settle()
    release()
    await settle()
    expect(f.filters.value.selectedRegions).toEqual(['pioneer-valley'])
    expect(window.location.search).toBe('?regions=pioneer-valley')
  })
})

describe('the group of venues with no area', () => {
  it('in a link is dropped for a visitor, who ends on the home area', async () => {
    query = { regions: 'other' }
    openHomePage()
    await settle()
    expect(useEventFilters().filters.value.selectedRegions).toEqual(['pioneer-valley'])
    expect(savedFilters().selectedRegions).toEqual(['pioneer-valley'])
  })

  it('stays for an admin', async () => {
    session.loggedIn.value = true
    ;(session as { user?: unknown }).user = ref({ role: 'ADMIN' })
    try {
      query = { regions: 'other' }
      openHomePage()
      await settle()
      expect(useEventFilters().filters.value.selectedRegions).toEqual(['other'])
    } finally {
      delete (session as { user?: unknown }).user
    }
  })
})

describe('Reset', () => {
  it('before the area is known waits for it like a first visit, and ends on the home area', async () => {
    server.nearest = boston
    const release = holdBack('/api/regions/nearest')
    const { waitingForArea } = openHomePage()
    const f = useEventFilters()
    f.setField('selectedGenres', ['folk'])
    f.resetFilters()
    await settle()
    expect(asked).toEqual([])
    expect(waitingForArea.value).toBe(true)

    await vi.advanceTimersByTimeAsync(1500)
    await settle()
    expect(areasAsked()).toEqual([['pioneer-valley']])

    release()
    await settle()
    expect(areasAsked().at(-1)).toEqual(['boston'])
    expect(savedFilters().selectedRegions).toEqual(['boston'])
  })

  it('after the person picked somewhere else goes back to the home area, never through every area', async () => {
    server.nearest = boston
    openHomePage()
    await settle()
    const f = useEventFilters()
    f.setField('selectedRegions', ['pioneer-valley'])
    f.setField('selectedGenres', ['folk'])
    await settle()
    asked = []

    f.resetFilters()
    await settle()

    expect(areasAsked()).toEqual([['boston']])
    expect(asked.at(-1)!.genres).toBeUndefined()
    expect(savedFilters().selectedRegions).toEqual(['boston'])
    expect(window.location.search).toBe('?regions=boston')
  })

  it('with only a stand-in to go on asks for it without saving it', async () => {
    storeHome('boston', true)
    holdBack('/api/regions')
    openHomePage()
    const f = useEventFilters()
    f.setField('selectedCities', ['Cambridge'])
    await settle()
    f.resetFilters()
    await settle()
    expect(areasAsked().at(-1)).toEqual(['boston'])
    expect(savedFilters()?.selectedRegions ?? []).toEqual([])
  })
})

describe('an area the visitor\'s list does not have', () => {
  it('in a link is asked for at once, then gives way to the home area when the list arrives: one more request', async () => {
    query = { regions: 'berkshires' }
    const release = holdBack('/api/regions')
    openHomePage()
    expect(areasAsked()).toEqual([['berkshires']])
    await vi.advanceTimersByTimeAsync(6000)
    expect(areasAsked()).toEqual([['berkshires']])
    expect(savedFilters().selectedRegions).toEqual(['berkshires'])

    release()
    await settle()

    expect(areasAsked()).toEqual([['berkshires'], ['pioneer-valley']])
    expect(savedFilters().selectedRegions).toEqual(['pioneer-valley'])
    expect(window.location.search).toBe('?regions=pioneer-valley')
  })

  it('is left as it is, in the address and the saved filters, when the list cannot be loaded', async () => {
    storeHome('boston', true)
    saveFilters({ selectedRegions: ['nyc'], selectedCities: ['Brooklyn'] })
    server.regions = new Error('down')
    openHomePage()
    await vi.advanceTimersByTimeAsync(10000)
    await settle()
    expect(areasAsked()).toEqual([['nyc']])
    expect(savedFilters()).toMatchObject({ selectedRegions: ['nyc'], selectedCities: ['Brooklyn'] })
  })

  it('beside a venue that is not theirs ends on the home area, not an empty list', async () => {
    query = { regions: 'bogus', venueIds: 'nope' }
    openHomePage()
    await settle()
    expect(asked.at(-1)).toMatchObject({ regions: ['pioneer-valley'], venueIds: undefined })
  })

  it('saved by an admin is replaced only once the signed-out list has loaded', async () => {
    session.loggedIn.value = true
    server.signedInRegions = [boston, valley, hidden]
    storeHome('pioneer-valley', true)
    saveFilters({ selectedRegions: ['nyc'], selectedCities: ['Brooklyn'] })
    openHomePage()
    await settle()
    expect(areasAsked()).toEqual([['nyc']])

    // Signed out while the list cannot be loaded: nothing is rewritten
    server.regions = new Error('down')
    session.loggedIn.value = false
    await settle()
    expect(useEventFilters().filters.value.selectedRegions).toEqual(['nyc'])

    // The retry brings the signed-out list
    server.regions = [boston, valley]
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(useEventFilters().filters.value).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedCities: [] })
    expect(areasAsked()).toEqual([['nyc'], ['pioneer-valley']])
  })
})

describe('the list of events', () => {
  it('is not asked for again on a return trip with the same filters', async () => {
    storeHome('boston', true)
    openHomePage()
    await settle()
    stopList?.()
    expect(asked.length).toBe(1)

    const again = useEventListLoader(venues, api)
    again.start()
    stopList = again.stop
    await settle()
    expect(asked.length).toBe(1)
    expect(again.currentFilters.value.regions).toEqual(['boston'])
  })

  it('is asked for again when a filter changes, and the change is saved', async () => {
    storeHome('boston', true)
    const { currentFilters } = openHomePage()
    await settle()
    const { filters } = useEventFilters()
    filters.value = { ...filters.value, selectedGenres: ['folk'] }
    await settle()
    expect(asked.length).toBe(2)
    expect(currentFilters.value.genres).toEqual(['folk'])
    expect(savedFilters().selectedGenres).toEqual(['folk'])
  })

  it('waits for a pause in typing before it searches', async () => {
    storeHome('boston', true)
    openHomePage()
    await settle()
    const { filters } = useEventFilters()
    filters.value = { ...filters.value, searchQuery: 'ja' }
    await settle()
    expect(searched).toEqual([])
    await vi.advanceTimersByTimeAsync(300)
    expect(searched.map(f => f.q)).toEqual(['ja'])
  })

  it('starts the pause again with each key, and searches once', async () => {
    storeHome('boston', true)
    openHomePage()
    await settle()
    const f = useEventFilters()
    f.setField('searchQuery', 'j')
    await settle()
    await vi.advanceTimersByTimeAsync(200)
    f.setField('searchQuery', 'ja')
    await settle()
    await vi.advanceTimersByTimeAsync(150)
    expect(searched).toEqual([])
    await vi.advanceTimersByTimeAsync(150)
    expect(searched.map(q => q.q)).toEqual(['ja'])
  })

  it('does not search after the page has gone', async () => {
    storeHome('boston', true)
    openHomePage()
    await settle()
    useEventFilters().setField('searchQuery', 'ja')
    await settle()
    stopList?.()
    await vi.advanceTimersByTimeAsync(300)
    expect(searched).toEqual([])
  })

  it('can be asked for again after a request that failed', async () => {
    storeHome('boston', true)
    holdBack('/api/regions')
    const working = api.fetchEvents
    api.fetchEvents = async (filters: EventFilters) => {
      asked.push(filters)
      error.value = 'down'
    }
    try {
      openHomePage()
      await settle()
      expect(asked.length).toBe(1)
      // The same filters again, as when favorites finish loading
      const { filters } = useEventFilters()
      filters.value = { ...filters.value }
      await settle()
      expect(asked.length).toBe(2)
    } finally {
      api.fetchEvents = working
    }
  })

  it('is not asked for again when the same filters are worked out again', async () => {
    storeHome('boston', true)
    openHomePage()
    await settle()
    const before = asked.length
    const { filters } = useEventFilters()
    filters.value = { ...filters.value }
    await settle()
    await vi.advanceTimersByTimeAsync(300)
    expect(asked.length).toBe(before)
  })

  it('waits for the venue list before asking for a venue link, and drops venues that are not in it', async () => {
    storeHome('boston', true)
    query = { venues: 'iron-horse,nope' }
    const all = venues.value
    venues.value = []
    openHomePage()
    await settle()
    expect(asked).toEqual([])

    venues.value = all
    await settle()
    expect(asked.map(f => f.venueIds)).toEqual([['v1']])
  })

  it('is left alone once the page has gone', async () => {
    storeHome('boston', true)
    openHomePage()
    await settle()
    stopList?.()
    const { filters } = useEventFilters()
    filters.value = { ...filters.value, selectedGenres: ['folk'] }
    await settle()
    expect(asked.length).toBe(1)
  })
})
