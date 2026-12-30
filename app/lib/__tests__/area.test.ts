import { describe, it, expect } from 'vitest'
import { areaChoices, areaLabel, areaMapView, areaNameFor, areaNameInSentence, areaNoteText, boundsAround, footerArea, listedArea, onlyAreaShown, savedMapCentre } from '../area'

const valley = { id: 'r1', name: 'the Pioneer Valley', slug: 'pioneer-valley', centroidLat: 42.32, centroidLng: -72.63, defaultRadius: 25 }
const boston = { id: 'r2', name: 'Boston', slug: 'boston', centroidLat: 42.36, centroidLng: -71.06, defaultRadius: 15 }
const holding = { id: 'r9', name: 'Other', slug: 'other', centroidLat: null, centroidLng: null, defaultRadius: 25 }
const hidden = { id: 'r7', name: 'New York City', slug: 'nyc' }

describe('the areas the control offers', () => {
  it('are the ones the regions list returned, in the same order', () => {
    expect(areaChoices([boston, valley]).map(a => a.slug)).toEqual(['boston', 'pioneer-valley'])
  })

  it('never include the holding area, even if the list held it', () => {
    expect(areaChoices([boston, holding, valley]).map(a => a.slug)).toEqual(['boston', 'pioneer-valley'])
  })

  it('are empty when the list is missing', () => {
    expect(areaChoices(undefined)).toEqual([])
    expect(areaChoices(null)).toEqual([])
  })
})

describe('an area from somewhere else (the account, the map position)', () => {
  it('is used when the list has it, taking the list\'s copy', () => {
    const fromAccount = { id: 'r2', name: 'stale name', slug: 'boston' }
    expect(listedArea(fromAccount, areaChoices([boston, valley]))).toEqual(areaChoices([boston])[0])
  })

  it('is dropped when the list does not have it, so a hidden area is never shown', () => {
    expect(listedArea(hidden, areaChoices([boston, valley]))).toBeNull()
  })

  it('is dropped when it is the holding area', () => {
    expect(listedArea(holding, areaChoices([boston, holding]))).toBeNull()
  })

  it('is nothing when there is none', () => {
    expect(listedArea(null, areaChoices([boston]))).toBeNull()
    expect(listedArea(undefined, areaChoices([boston]))).toBeNull()
  })
})

describe('the name shown for an area', () => {
  it('drops a leading "the"', () => {
    expect(areaLabel('the Pioneer Valley')).toBe('Pioneer Valley')
    expect(areaLabel('The Berkshires')).toBe('Berkshires')
    expect(areaLabel('Boston')).toBe('Boston')
    expect(areaLabel('Theatre District')).toBe('Theatre District')
  })

})

describe('the saved map position', () => {
  it('gives the centre of the saved view', () => {
    expect(savedMapCentre(JSON.stringify({ north: 43, south: 42, east: -72, west: -73 }))).toEqual({ lat: 42.5, lng: -72.5 })
  })

  it('is nothing when none is saved or it cannot be read', () => {
    expect(savedMapCentre(null)).toBeNull()
    expect(savedMapCentre('not json')).toBeNull()
    expect(savedMapCentre('{"north":43}')).toBeNull()
    expect(savedMapCentre('{"north":"a","south":"b","east":"c","west":"d"}')).toBeNull()
    expect(savedMapCentre('[]')).toBeNull()
  })

  it('reads back the centre of a view saved around an area', () => {
    const centre = savedMapCentre(JSON.stringify(boundsAround(boston.centroidLat, boston.centroidLng, boston.defaultRadius)))
    expect(centre!.lat).toBeCloseTo(boston.centroidLat, 6)
    expect(centre!.lng).toBeCloseTo(boston.centroidLng, 6)
  })
})

describe('a map view around an area', () => {
  it('reaches the given miles north, south, east and west', () => {
    const b = boundsAround(42.32, -72.63, 25)
    // A degree of latitude is about 69 miles
    expect((b.north - b.south) * 69).toBeCloseTo(50, 0)
    // A degree of longitude is shorter this far north
    const milesWide = (b.east - b.west) * 69 * Math.cos(42.32 * Math.PI / 180)
    expect(milesWide).toBeCloseTo(50, 0)
    expect(b.west).toBeLessThan(-72.63)
    expect(b.east).toBeGreaterThan(-72.63)
  })
})

describe('the footer\'s area line and its dialog', () => {
  it('names the current area and offers every area as a radio, the current one checked', () => {
    expect(footerArea(areaChoices([boston, valley]), valley)).toEqual({
      name: 'the Pioneer Valley',
      canChange: true,
      options: [
        { id: 'r2', label: 'Boston', current: false },
        { id: 'r1', label: 'Pioneer Valley', current: true },
      ],
    })
  })

  it('shows the name alone when there is only one area', () => {
    expect(footerArea(areaChoices([valley]), valley)).toMatchObject({ name: 'the Pioneer Valley', canChange: false })
  })

  it('shows nothing until an area is known', () => {
    expect(footerArea(areaChoices([boston, valley]), null)).toBeNull()
  })

  it('shows nothing for an area the list does not have', () => {
    expect(footerArea(areaChoices([boston, valley]), hidden)).toBeNull()
  })
})

describe('the name shown for an area a filter names', () => {
  it('is the name the events gave, without a leading "the"', () => {
    expect(areaNameFor('pioneer-valley', { 'pioneer-valley': 'the Pioneer Valley' }, [])).toBe('Pioneer Valley')
  })

  it('is otherwise the name in the list this visitor was given', () => {
    expect(areaNameFor('boston', {}, areaChoices([boston, valley]))).toBe('Boston')
  })

  it('is never the slug, which could be a hidden area\'s', () => {
    expect(areaNameFor('nyc', {}, areaChoices([boston, valley]))).toBeNull()
  })
})

describe('the map view of an area', () => {
  it('reaches the area\'s radius each way from its centre', () => {
    expect(areaMapView(boston)).toEqual(boundsAround(42.36, -71.06, 15))
  })

  it('reaches 25 miles when the area has no radius', () => {
    expect(areaMapView({ ...boston, defaultRadius: null })).toEqual(boundsAround(42.36, -71.06, 25))
  })

  it('is nothing for an area with no centre, or no area', () => {
    expect(areaMapView(holding)).toBeNull()
    expect(areaMapView(null)).toBeNull()
  })
})

describe('an area\'s name inside a sentence', () => {
  it('keeps the "the" that the short label drops', () => {
    expect(areaNameInSentence('pioneer-valley', { 'pioneer-valley': 'the Pioneer Valley' }, [])).toBe('the Pioneer Valley')
  })

  it('has no "the" for an area whose name does not take one', () => {
    expect(areaNameInSentence('boston', {}, areaChoices([boston, valley]))).toBe('Boston')
  })

  it('falls back to the list this visitor was given', () => {
    expect(areaNameInSentence('pioneer-valley', {}, areaChoices([boston, valley]))).toBe('the Pioneer Valley')
  })

  it('is never the slug, which could be a hidden area\'s', () => {
    expect(areaNameInSentence('nyc', {}, areaChoices([boston, valley]))).toBeNull()
  })
})

describe('areaNoteText', () => {
  const valley = { id: 'pv', name: 'the Pioneer Valley', slug: 'pioneer-valley' }

  it('names the area shown and offers another', () => {
    expect(areaNoteText('near', valley)).toEqual({ before: 'Showing events around the Pioneer Valley. Not your area?', change: 'Change it' })
  })

  it('says venues on the venues page', () => {
    expect(areaNoteText('near', valley, 'venues')?.before).toBe('Showing venues around the Pioneer Valley. Not your area?')
    expect(areaNoteText('far', valley, 'venues')?.before).toBe('We don\'t have venues near you yet, so this is the Pioneer Valley.')
  })

  it('tells someone far away why they see it', () => {
    expect(areaNoteText('far', valley)).toEqual({ before: 'We don\'t have events near you yet, so this is the Pioneer Valley.', change: 'Pick another area' })
  })

  it('is nothing without a note or an area', () => {
    expect(areaNoteText(null, valley)).toBeNull()
    expect(areaNoteText('near', null)).toBeNull()
  })
})

describe('onlyAreaShown', () => {
  const none = { selectedRegions: [] as string[], selectedCities: [] as string[], selectedVenueIds: [] as string[] }

  it('is the one area listed, named or by default', () => {
    expect(onlyAreaShown({ ...none, selectedRegions: ['boston'] }, null)).toBe('boston')
    expect(onlyAreaShown(none, 'brooklyn')).toBe('brooklyn')
  })

  it('is none for several areas, everywhere, or towns and venues', () => {
    expect(onlyAreaShown({ ...none, selectedRegions: ['boston', 'manhattan'] }, null)).toBeNull()
    expect(onlyAreaShown(none, null)).toBeNull()
    expect(onlyAreaShown({ ...none, selectedCities: ['Boston'] }, null)).toBeNull()
    expect(onlyAreaShown({ ...none, selectedRegions: ['boston'], selectedVenueIds: ['v'] }, null)).toBeNull()
  })
})
