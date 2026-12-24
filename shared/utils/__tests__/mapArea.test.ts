import { describe, it, expect } from 'vitest'
import { parseMapBounds, parseMapNear, readMapArea, mapAreaQuery, inMapArea, venueIdsInMapArea, boundsArea, nearArea, areaView, MAP_AREA_KEYS } from '../mapArea'

describe('parseMapBounds', () => {
  it('reads south,west,north,east', () => {
    expect(parseMapBounds('42.1,-73.5,42.9,-72.1')).toEqual({ kind: 'bounds', south: 42.1, west: -73.5, north: 42.9, east: -72.1 })
  })

  it.each([
    ['', 'empty'],
    ['42.1,-73.5,42.9', 'three numbers'],
    ['42.1,-73.5,42.9,-72.1,1', 'five numbers'],
    ['42.9,-73.5,42.1,-72.1', 'south above north'],
    ['42.1,-72.1,42.9,-73.5', 'west past east'],
    ['42.1,-73.5,42.1,-72.1', 'no height'],
    ['42.1,-73.5,42.9,-73.5', 'no width'],
    ['-91,-73.5,42.9,-72.1', 'latitude out of range'],
    ['42.1,-181,42.9,-72.1', 'longitude out of range'],
    ['42.1,-73.5,91,-72.1', 'north out of range'],
    ['42.1,-73.5,42.9,181', 'east out of range'],
    ['a,b,c,d', 'not numbers'],
    ['NaN,-73.5,42.9,-72.1', 'NaN'],
    ['Infinity,-73.5,42.9,-72.1', 'Infinity'],
    ['1e1,-73.5,42.9,-72.1', 'exponent'],
    ['0x10,-73.5,42.9,-72.1', 'hex'],
    [' 42.1,-73.5,42.9,-72.1', 'space'],
    ['42.1,,42.9,-72.1', 'a gap'],
    ['+42.1,-73.5,42.9,-72.1', 'plus sign'],
    ['42.,-73.5,42.9,-72.1', 'trailing point'],
    ['42.123456789,-73.5,42.9,-72.1', 'too many decimals'],
  ])('refuses %s (%s)', (text) => {
    expect(parseMapBounds(text)).toBeNull()
  })

  it('refuses anything that is not one string', () => {
    expect(parseMapBounds(['42.1,-73.5,42.9,-72.1', '1,1,2,2'])).toBeNull()
    expect(parseMapBounds(undefined)).toBeNull()
    expect(parseMapBounds(5)).toBeNull()
  })
})

describe('parseMapNear', () => {
  it('reads lat,lng,miles', () => {
    expect(parseMapNear('42.3,-72.6,10')).toEqual({ kind: 'near', lat: 42.3, lng: -72.6, miles: 10 })
  })

  it.each(['42.3,-72.6', '42.3,-72.6,10,1', '42.3,-72.6,0', '42.3,-72.6,-5', '42.3,-72.6,101', '91,-72.6,10', '42.3,181,10', '42.3,-72.6,ten', '42.3,-72.6,1e2', ''])('refuses %s', (text) => {
    expect(parseMapNear(text)).toBeNull()
  })
})

describe('readMapArea', () => {
  it('is nothing when neither parameter is there', () => {
    expect(readMapArea({ regions: 'pioneer-valley' })).toEqual({ area: null, invalid: false })
  })

  it('reads either parameter', () => {
    expect(readMapArea({ mapBounds: '42.1,-73.5,42.9,-72.1' })).toEqual({ area: { kind: 'bounds', south: 42.1, west: -73.5, north: 42.9, east: -72.1 }, invalid: false })
    expect(readMapArea({ mapNear: '42.3,-72.6,10' })).toEqual({ area: { kind: 'near', lat: 42.3, lng: -72.6, miles: 10 }, invalid: false })
  })

  it('a parameter that is there and wrong is invalid, never nothing', () => {
    expect(readMapArea({ mapBounds: 'nonsense' })).toEqual({ area: null, invalid: true })
    expect(readMapArea({ mapBounds: '' })).toEqual({ area: null, invalid: true })
    expect(readMapArea({ mapNear: ['42.3,-72.6,10', '42.3,-72.6,10'] })).toEqual({ area: null, invalid: true })
  })

  it('both at once is invalid', () => {
    expect(readMapArea({ mapBounds: '42.1,-73.5,42.9,-72.1', mapNear: '42.3,-72.6,10' })).toEqual({ area: null, invalid: true })
  })

  it('names its parameters', () => {
    expect(MAP_AREA_KEYS).toEqual(['mapBounds', 'mapNear'])
  })
})

describe('mapAreaQuery', () => {
  it('writes what the parser reads', () => {
    const bounds = boundsArea({ south: 42.123456789, west: -73.5, north: 42.9, east: -72.1 })!
    expect(mapAreaQuery(bounds)).toEqual({ mapBounds: '42.12346,-73.5,42.9,-72.1' })
    expect(readMapArea(mapAreaQuery(bounds)).area).toEqual(bounds)
    const near = nearArea({ lat: 42.3000001, lng: -72.6 }, 10)!
    expect(mapAreaQuery(near)).toEqual({ mapNear: '42.3,-72.6,10' })
    expect(readMapArea(mapAreaQuery(near)).area).toEqual(near)
    expect(mapAreaQuery(null)).toEqual({})
  })

  it('never writes an exponent for a number near zero', () => {
    const bounds = boundsArea({ south: -0.0000001, west: 0.00000004, north: 1, east: 1 })!
    expect(readMapArea(mapAreaQuery(bounds)).area).toEqual(bounds)
  })
})

describe('boundsArea', () => {
  it('keeps a view wider than the world inside it', () => {
    expect(boundsArea({ south: -120, west: -400, north: 95, east: 300 })).toEqual({ kind: 'bounds', south: -90, west: -180, north: 90, east: 180 })
  })

  it('is nothing for a view with no size', () => {
    expect(boundsArea({ south: 42, west: -72, north: 42, east: -72 })).toBeNull()
  })

  it('refuses a radius it could not send', () => {
    expect(nearArea({ lat: 42, lng: -72 }, 0)).toBeNull()
    expect(nearArea({ lat: 42, lng: -72 }, 500)).toBeNull()
  })
})

const venues = [
  { id: 'inside', latitude: 42.5, longitude: -72.5 },
  { id: 'south-edge', latitude: 42, longitude: -72.5 },
  { id: 'north-edge', latitude: 43, longitude: -72.5 },
  { id: 'west-edge', latitude: 42.5, longitude: -73 },
  { id: 'east-edge', latitude: 42.5, longitude: -72 },
  { id: 'corner', latitude: 43, longitude: -72 },
  { id: 'just-outside', latitude: 43.00001, longitude: -72.5 },
  { id: 'far', latitude: 40.7, longitude: -74 },
  { id: 'no-coordinates', latitude: null, longitude: null },
  { id: 'half', latitude: 42.5, longitude: null },
  { id: 'undefined' },
]

describe('inMapArea', () => {
  const bounds = { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 }

  it('counts the venues inside the edges, edges included', () => {
    expect(venueIdsInMapArea(venues, bounds)).toEqual(['inside', 'south-edge', 'north-edge', 'west-edge', 'east-edge', 'corner'])
  })

  it('a venue without coordinates is in no map area', () => {
    const world = { kind: 'bounds' as const, south: -90, west: -180, north: 90, east: 180 }
    expect(venueIdsInMapArea(venues, world)).not.toContain('no-coordinates')
    expect(venueIdsInMapArea(venues, world)).not.toContain('half')
    expect(venueIdsInMapArea(venues, world)).not.toContain('undefined')
    expect(inMapArea({ latitude: null, longitude: null }, { kind: 'near', lat: 0, lng: 0, miles: 100 })).toBe(false)
  })

  it('counts the venues within the distance, the distance itself included', () => {
    // One degree of latitude at the radius used is 69.0975... miles
    const near = { kind: 'near' as const, lat: 42, lng: -72.5, miles: 69.1 }
    expect(inMapArea({ latitude: 43, longitude: -72.5 }, near)).toBe(true)
    expect(inMapArea({ latitude: 43, longitude: -72.5 }, { ...near, miles: 69 })).toBe(false)
    expect(inMapArea({ latitude: 42, longitude: -72.5 }, { ...near, miles: 0.01 })).toBe(true)
    expect(venueIdsInMapArea(venues, { kind: 'near', lat: 42.5, lng: -72.5, miles: 5 })).toEqual(['inside'])
  })
})

describe('areaView', () => {
  it('is the bounds themselves, or the box round a circle', () => {
    expect(areaView({ kind: 'bounds', south: 42, west: -73, north: 43, east: -72 })).toEqual({ south: 42, west: -73, north: 43, east: -72 })
    const view = areaView({ kind: 'near', lat: 42, lng: -72, miles: 69.0975 })
    expect(view.north).toBeCloseTo(43, 2)
    expect(view.south).toBeCloseTo(41, 2)
    expect(view.east).toBeGreaterThan(-71)
    expect(view.west).toBeLessThan(-73)
  })
})

describe('rules the fourth review found unpinned', () => {
  const bounds = { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 }

  it('a venue outside by longitude alone is outside, on either side', () => {
    expect(inMapArea({ latitude: 42.5, longitude: -73.00001 }, bounds)).toBe(false)
    expect(inMapArea({ latitude: 42.5, longitude: -71.99999 }, bounds)).toBe(false)
    expect(inMapArea({ latitude: 42.5, longitude: -60 }, bounds)).toBe(false)
    expect(venueIdsInMapArea([{ id: 'same-latitude-band', latitude: 42.5, longitude: -71 }], bounds)).toEqual([])
  })

  it('measures an east-west distance on the ground: a degree of longitude at 42 north is about 51 miles, not 69', () => {
    const east = { latitude: 42, longitude: -71.5 }
    expect(inMapArea(east, { kind: 'near', lat: 42, lng: -72.5, miles: 52 })).toBe(true)
    expect(inMapArea(east, { kind: 'near', lat: 42, lng: -72.5, miles: 51 })).toBe(false)
  })

  it('counts a venue exactly at the distance', () => {
    expect(inMapArea({ latitude: 42, longitude: -72 }, { kind: 'near', lat: 42, lng: -72, miles: 0 })).toBe(true)
  })

  it('a venue whose coordinates are not numbers is in no map area', () => {
    const text = { latitude: '42.5', longitude: '-72.5' } as unknown as { latitude: number, longitude: number }
    expect(inMapArea(text, bounds)).toBe(false)
    expect(inMapArea(text, { kind: 'near', lat: 42.5, lng: -72.5, miles: 10 })).toBe(false)
  })

  it('an empty mapNear is invalid, like an empty mapBounds, never no map area', () => {
    expect(readMapArea({ mapNear: '' })).toEqual({ area: null, invalid: true })
    expect(readMapArea({ mapNear: null })).toEqual({ area: null, invalid: true })
    expect(readMapArea({ mapNear: '42.3,-72.6,10', mapBounds: '' })).toEqual({ area: null, invalid: true })
  })

  it('miles take two decimals at most', () => {
    expect(parseMapNear('42.3,-72.6,10.25')).toMatchObject({ miles: 10.25 })
    expect(parseMapNear('42.3,-72.6,10.125')).toBeNull()
    expect(nearArea({ lat: 42.3, lng: -72.6 }, 10.126)).toMatchObject({ miles: 10.13 })
  })

  it('a parameter given twice is never joined into one value', () => {
    expect(parseMapBounds(['42.1,-73.5', '42.9,-72.1'])).toBeNull()
    expect(parseMapNear(['42.3,-72.6', '10'])).toBeNull()
    expect(readMapArea({ mapBounds: ['42.1,-73.5', '42.9,-72.1'] })).toEqual({ area: null, invalid: true })
  })

  it('never hands on a negative zero', () => {
    const area = boundsArea({ south: -0.0000001, west: -0.0000001, north: 1, east: 1 })!
    expect(Object.is(area.south, 0)).toBe(true)
    expect(Object.is(area.west, 0)).toBe(true)
    expect(mapAreaQuery(area)).toEqual({ mapBounds: '0,0,1,1' })
    expect(Object.is(nearArea({ lat: -0.0000001, lng: 5 }, 10)!.lat, 0)).toBe(true)
  })
})
