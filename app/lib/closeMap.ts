/**
 * Take a Leaflet map off the page. Leaflet ends a zoom a quarter of a second
 * after it starts, even when the map has been removed by then, and fails on the
 * missing map. It has no public way to call the zoom off, only its own flag.
 */
export function closeMap(map: { remove: () => unknown }): void {
  (map as { _animatingZoom?: boolean })._animatingZoom = false
  map.remove()
}
