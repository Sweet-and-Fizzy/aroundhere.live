import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { useLocationFilter } from '../useLocationFilter'

const areas = ref([{ id: 'r2', name: 'Boston', slug: 'boston' }])
vi.stubGlobal('useCurrentRegion', () => ({ regionName: ref('the area') }))
const listedSlugs = ref<string[] | null>(['boston'])
vi.stubGlobal('useArea', () => ({ areas, listed: listedSlugs }))
const mapFilteredVenueIds = ref<string[] | null>(null)
vi.stubGlobal('useEventFilters', () => ({ mapFilteredVenueIds }))

const label = (regions: string[], regionNames: Record<string, string> = {}) =>
  useLocationFilter(ref([]), ref({ regionNames }), ref(regions), ref([]), ref([])).locationSummary.value

describe('the Location label for a selected area', () => {
  it('is the area\'s name, from the counts or from the visitor\'s list', () => {
    expect(label(['pioneer-valley'], { 'pioneer-valley': 'Pioneer Valley' })).toContain('Pioneer Valley')
    expect(label(['boston'])).toContain('Boston')
  })

  it('never shows the slug of an area with no name to show, which could be a hidden one', () => {
    expect(label(['nyc'])).toBe('Area')
    expect(label(['nyc', 'upstate'])).toBe('Area and Area')
    expect(label(['nyc', 'upstate', 'elsewhere'])).toBe('Area and 2 more')
  })
})

describe('the tree of areas, towns and venues', () => {
  const venues = ref([
    { id: 'a', name: 'Iron Horse', city: 'Northampton', regionId: 'r1' },
    { id: 'b', name: 'Stone Church', city: 'Brattleboro', regionId: 'r1' },
    { id: 'c', name: 'Somewhere', city: 'Nowhere', regionId: 'held' },
  ])
  const facets = ref({ venueCounts: { a: 2, b: 1, c: 4 }, cityRegions: { Northampton: 'pioneer-valley' }, regionNames: { 'pioneer-valley': 'the Pioneer Valley' } })
  const tree = () => useLocationFilter(venues, facets, ref([]), ref([]), ref([])).venuesByRegion.value
  const withAreas = (list: string[] | null, run: () => void) => {
    areas.value = [{ id: 'r1', name: 'the Pioneer Valley', slug: 'pioneer-valley' }]
    listedSlugs.value = list
    run()
    areas.value = [{ id: 'r2', name: 'Boston', slug: 'boston' }]
    listedSlugs.value = ['boston']
    mapFilteredVenueIds.value = null
  }

  it('puts a town the counts leave out under its own area, and gives nobody else a group for the holding area', () => {
    withAreas(['pioneer-valley'], () => {
      const groups = tree()
      expect(groups.map(g => g.region)).toEqual(['pioneer-valley'])
      expect(groups[0]!.cities.map(c => c.city)).toEqual(['Brattleboro', 'Northampton'])
    })
  })

  it('shows the holding area to someone whose list has it', () => {
    withAreas(['pioneer-valley', 'other'], () => {
      expect(tree().map(g => g.region)).toEqual(['pioneer-valley', 'other'])
    })
  })

  it('shows only the map\'s venues while the map narrows the list', () => {
    withAreas(['pioneer-valley'], () => {
      mapFilteredVenueIds.value = ['b']
      expect(tree()[0]!.cities.map(c => c.city)).toEqual(['Brattleboro'])
      mapFilteredVenueIds.value = []
      expect(tree()).toEqual([])
    })
  })
})

