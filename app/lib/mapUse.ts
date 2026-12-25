/**
 * Telling a move the person made on a map from one the map made by itself.
 *
 * A map reports where it is looking after every move, and the events list can
 * narrow to that. Only a move the person made should narrow it: not the map
 * opening, fitting itself, making room for a popup, or changing size.
 */
import { boundsArea, nearArea, type MapAreaFilter } from '../../shared/utils/mapArea'

/** Something that happened on the map, reduced to what the decision needs. */
export interface MapGesture {
  // A DOM event type, or Leaflet's 'dragstart' / 'boxzoomstart'
  type: string
  key?: string
  // The key's code, which is what Leaflet's keyboard handling goes by
  keyCode?: number
  // Ctrl, Alt or the command key is held, when the map ignores the key
  modified?: boolean
  // Fingers down, for a touch
  touches?: number
  // The map itself has the focus, which is when its keys work
  onMap?: boolean
  onZoomButton?: boolean
  // On the zoom buttons or attribution, where the map does not respond
  onControl?: boolean
  // Whether the wheel zooms this map (off where the page scrolls over it)
  wheelZooms?: boolean
}

// The keys Leaflet pans and zooms on (Map.Keyboard's keyCodes): the arrows, then
// its zoom-in and zoom-out codes. By code, so Shift+minus counts as it zooms.
const MAP_KEY_CODES = [37, 38, 39, 40, 187, 107, 61, 171, 189, 109, 54, 173]

/**
 * Whether this is the person moving or zooming the map. A click with no drag,
 * Tab, and focus arriving are not: none of them is the person choosing a place.
 */
export function isMapUse(gesture: MapGesture): boolean {
  switch (gesture.type) {
    case 'dragstart':
    case 'boxzoomstart':
      return true
    case 'click':
      return gesture.onZoomButton === true
    case 'wheel':
      return gesture.wheelZooms === true && !gesture.onControl
    case 'dblclick':
      return !gesture.onControl
    case 'touchstart':
      return (gesture.touches ?? 0) >= 2
    case 'keydown':
      return gesture.onMap === true && !gesture.modified && MAP_KEY_CODES.includes(gesture.keyCode ?? -1)
    default:
      return false
  }
}

/**
 * Whose move the map is in the middle of. The person's use holds until the map
 * next moves by itself, since one gesture can end in several reported moves.
 */
export function moveTracker() {
  let cause: 'none' | 'person' | 'resize' = 'none'
  return {
    use() {
      cause = 'person'
    },
    // The map is about to move by itself
    automatic() {
      cause = 'none'
    },
    // The map's box changed size, which reports a new view nobody chose
    resized() {
      cause = 'resize'
    },
    // A move has been reported
    ended() {
      if (cause === 'resize') cause = 'none'
    },
    byPerson: () => cause === 'person',
    // The view a change of size leaves is not one to reopen on
    savesView: () => cause !== 'resize',
  }
}

/** A map that is hidden or has no size is looking at nothing, so it has nothing to report. */
export function hasSize(box: { width: number, height: number } | null | undefined): boolean {
  return !!box && box.width > 0 && box.height > 0
}

/**
 * Whether a report from the sidebar's map narrows the list. Opening the map
 * changes nothing; `quiet` is the map being rebuilt for a new home area.
 */
export function narrowsList(byPerson: boolean, quiet: boolean): boolean {
  return byPerson && !quiet
}

/** What the map counts: the venues in view ('view'), or those within so many miles of its centre. */
export type MapArea = number | 'view'

/**
 * A map starts by counting what is in view, so the markers the person sees are
 * the venues listed and zooming widens or narrows the list. A radius is a
 * choice they make from the map's own control.
 */
export const DEFAULT_MAP_AREA: MapArea = 'view'

/** The mode a map opens in: that of the narrowing in force, so its control says what is listed. */
export function areaMode(narrowing: MapAreaFilter | null | undefined): MapArea {
  return narrowing?.kind === 'near' ? narrowing.miles : DEFAULT_MAP_AREA
}

interface Point {
  lat: number
  lng: number
}

/**
 * Where a radius is counted from, and its circle drawn, after the map has
 * moved. The person's move takes it along; a move the map made by itself
 * leaves it, so the circle always shows the narrowing in force.
 */
export function radiusCentre(held: Point | null, mapCentre: Point, byPerson: boolean): Point {
  return held && !byPerson ? held : mapCentre
}

/**
 * The area a map reports: what it shows in visible mode, or the radius round
 * the held centre. Null when there is nothing it could send.
 */
export function areaReported(
  mode: MapArea,
  view: { north: number, south: number, east: number, west: number },
  centre: Point | null,
): MapAreaFilter | null {
  if (mode === 'view') return boundsArea(view)
  return centre ? nearArea(centre, mode) : null
}
