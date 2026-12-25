import { describe, it, expect } from 'vitest'
import { DEFAULT_MAP_AREA, areaMode, areaReported, hasSize, isMapUse, moveTracker, narrowsList, radiusCentre } from '../mapUse'

describe('what counts as the person using the map', () => {
  it('a drag, and a zoom box drawn on it', () => {
    expect(isMapUse({ type: 'dragstart' })).toBe(true)
    expect(isMapUse({ type: 'boxzoomstart' })).toBe(true)
  })

  it('the zoom buttons, by mouse or keyboard, but no other click', () => {
    expect(isMapUse({ type: 'click', onZoomButton: true })).toBe(true)
    expect(isMapUse({ type: 'click' })).toBe(false)
    expect(isMapUse({ type: 'pointerdown' })).toBe(false)
    expect(isMapUse({ type: 'mousedown' })).toBe(false)
  })

  it('the wheel only where it zooms the map', () => {
    expect(isMapUse({ type: 'wheel', wheelZooms: true })).toBe(true)
    expect(isMapUse({ type: 'wheel', wheelZooms: false })).toBe(false)
    expect(isMapUse({ type: 'wheel', wheelZooms: true, onControl: true })).toBe(false)
  })

  it('a double click on the map, not on its controls', () => {
    expect(isMapUse({ type: 'dblclick' })).toBe(true)
    expect(isMapUse({ type: 'dblclick', onControl: true })).toBe(false)
  })

  it('a pinch, not one finger touching', () => {
    expect(isMapUse({ type: 'touchstart', touches: 2 })).toBe(true)
    expect(isMapUse({ type: 'touchstart', touches: 1 })).toBe(false)
  })

  // Leaflet goes by key code and does not mind Shift, so the same codes count here
  it.each([
    ['left', 37], ['up', 38], ['right', 39], ['down', 40],
    ['equals/plus', 187], ['numpad plus', 107], ['Firefox equals', 61], ['plus on some layouts', 171],
    ['minus', 189], ['numpad minus', 109], ['6', 54], ['Firefox minus', 173],
  ])('the %s key with the map itself focused', (_name, keyCode) => {
    expect(isMapUse({ type: 'keydown', keyCode, onMap: true })).toBe(true)
    expect(isMapUse({ type: 'keydown', keyCode, onMap: false })).toBe(false)
  })

  it('those keys with Shift held, as Shift+minus zooms out too', () => {
    expect(isMapUse({ type: 'keydown', keyCode: 189, key: '_', onMap: true })).toBe(true)
  })

  it('not with Ctrl, Alt or the command key held, which the map ignores', () => {
    expect(isMapUse({ type: 'keydown', keyCode: 189, onMap: true, modified: true })).toBe(false)
    expect(isMapUse({ type: 'keydown', keyCode: 37, onMap: true, modified: true })).toBe(false)
  })

  it.each([['Tab', 9], ['Enter', 13], ['Space', 32], ['Escape', 27], ['a', 65], ['5', 53]])('not the %s key', (_name, keyCode) => {
    expect(isMapUse({ type: 'keydown', keyCode, onMap: true })).toBe(false)
  })

  it('not focus arriving on it or on a marker', () => {
    expect(isMapUse({ type: 'focusin' })).toBe(false)
    expect(isMapUse({ type: 'focus' })).toBe(false)
  })
})

describe('whose move the map is reporting', () => {
  it('is nobody\'s as the map opens', () => {
    expect(moveTracker().byPerson()).toBe(false)
  })

  it('is the person\'s once they use it, and stays theirs through the moves that follow', () => {
    const moves = moveTracker()
    moves.use()
    expect(moves.byPerson()).toBe(true)
    moves.ended()
    expect(moves.byPerson()).toBe(true)
  })

  it('is not theirs when the map then moves by itself: a fit, a popup making room, focus landing on a marker', () => {
    const moves = moveTracker()
    moves.use()
    moves.automatic()
    expect(moves.byPerson()).toBe(false)
  })

  it('is not theirs when the map only changed size, until they use it again', () => {
    const moves = moveTracker()
    moves.use()
    moves.resized()
    expect(moves.byPerson()).toBe(false)
    moves.ended()
    expect(moves.byPerson()).toBe(false)
    moves.use()
    expect(moves.byPerson()).toBe(true)
  })

  it('does not save the view a change of size left, and saves again after it', () => {
    const moves = moveTracker()
    expect(moves.savesView()).toBe(true)
    moves.resized()
    expect(moves.savesView()).toBe(false)
    moves.ended()
    expect(moves.savesView()).toBe(true)
  })
})

describe('a map that is hidden or has no size', () => {
  it('has nothing to report', () => {
    expect(hasSize({ width: 0, height: 0 })).toBe(false)
    expect(hasSize({ width: 252, height: 0 })).toBe(false)
    expect(hasSize({ width: 0, height: 220 })).toBe(false)
    expect(hasSize(null)).toBe(false)
  })

  it('reports once it is on the page with a size', () => {
    expect(hasSize({ width: 252, height: 220 })).toBe(true)
  })
})

describe('the sidebar map narrowing the list', () => {
  it('happens only for a move the person made', () => {
    expect(narrowsList(true, false)).toBe(true)
    expect(narrowsList(false, false)).toBe(false)
  })

  it('does not happen while the map is being rebuilt for a new home area', () => {
    expect(narrowsList(true, true)).toBe(false)
  })
})

describe('what the map counts', () => {
  it('starts as whatever is in view, with nothing chosen: what the person sees is what is listed', () => {
    expect(DEFAULT_MAP_AREA).toBe('view')
    expect(areaMode(null)).toBe('view')
    expect(areaMode(undefined)).toBe('view')
  })

  it('opens in the mode of the narrowing in force, so its control says what is listed', () => {
    expect(areaMode({ kind: 'bounds', south: 42, west: -73, north: 43, east: -72 })).toBe('view')
    expect(areaMode({ kind: 'near', lat: 42.3, lng: -72.6, miles: 10 })).toBe(10)
    expect(areaMode({ kind: 'near', lat: 42.3, lng: -72.6, miles: 7.5 })).toBe(7.5)
  })
})

describe('where a radius is counted from, and its circle drawn', () => {
  const held = { lat: 42.3, lng: -72.6 }
  const moved = { lat: 42.5, lng: -72.4 }

  it('follows the map when the person moves it: circle and list go together', () => {
    expect(radiusCentre(held, moved, true)).toEqual(moved)
  })

  it('stays where it was when the map moves by itself (a popup making room, the opening fit)', () => {
    expect(radiusCentre(held, moved, false)).toBe(held)
  })

  it('is the middle of the map when there is none yet', () => {
    expect(radiusCentre(null, moved, false)).toEqual(moved)
  })
})

describe('the area a map reports', () => {
  const view = { north: 42.512345678, south: 42.0, east: -72.3, west: -72.9 }
  const centre = { lat: 42.3, lng: -72.6 }

  it('is what it shows in visible mode', () => {
    expect(areaReported('view', view, null)).toEqual({ kind: 'bounds', south: 42, west: -72.9, north: 42.51235, east: -72.3 })
  })

  it('is the radius round the held centre in radius mode, wherever the map is looking', () => {
    expect(areaReported(10, view, centre)).toEqual({ kind: 'near', lat: 42.3, lng: -72.6, miles: 10 })
  })

  it('is nothing for a view with no size, or a radius with no centre', () => {
    expect(areaReported('view', { north: 42, south: 42, east: -72, west: -72 }, null)).toBeNull()
    expect(areaReported(10, view, null)).toBeNull()
  })
})
