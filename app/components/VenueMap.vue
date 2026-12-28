<script setup lang="ts">
import { closeMap } from '~/lib/closeMap'
import { shallowRef } from 'vue'
import { areaMode, areaReported, hasSize, isMapUse, moveTracker, radiusCentre, type MapArea } from '~/lib/mapUse'
import { areaView, type MapAreaFilter } from '~~/shared/utils/mapArea'
import type { Map as LeafletMap, Circle as LeafletCircle, Marker as LeafletMarker, TileLayer, Tooltip } from 'leaflet'
import { labelSide, pathToOpen, pinLabelElement, type LabelSide, type PinLabel } from '~/lib/venuePins'

interface Venue {
  id: string
  name: string
  slug: string
  latitude?: number | null
  longitude?: number | null
  city?: string | null
  address?: string | null
}

interface MapBounds {
  north: number
  south: number
  east: number
  west: number
}

const props = withDefaults(defineProps<{
  venues: Venue[]
  persistKey?: string // localStorage key for persisting map bounds
  openOn?: MapBounds | null // Open on this view; for a map with no persistKey
  showControls?: boolean // Show search, locate, and radius controls
  forceCenter?: boolean // Force center on venues, ignore saved bounds
  // False where the page should keep scrolling over the map; the wheel zooms by default
  scrollWheelZoom?: boolean
  // False where a list beside the map is the keyboard route to its venues
  markerTabStops?: boolean
  // The narrowing in force where the map narrows a list (null for none). The
  // map opens on it and in its mode, and its circle shows it. Left out where
  // the map keeps its own.
  narrowing?: MapAreaFilter | null
  // The venues page: plain dots that a list beside the map points at and selects,
  // in place of pins with popups. The map fills its box and has no border.
  dots?: boolean
  pointedId?: string | null
  selectedId?: string | null
  // The selected dot's label: its name, a line about it and its links
  pinLabel?: (venueId: string) => PinLabel | null
}>(), {
  scrollWheelZoom: true,
  markerTabStops: true,
})

const emit = defineEmits<{
  // The area the map counts: what it shows, or the radius round where the
  // person last put it. byPerson: the person moved or zoomed the map or chose
  // the area, rather than the map opening, fitting itself or changing size.
  area: [area: MapAreaFilter, byPerson: boolean]
  // After the map has reported where it opened; anything later is a move
  ready: []
  // A dot was pressed (dots mode)
  pick: [venueId: string]
}>()

// Component refs
const locationSearchRef = ref<{ setQuery: (q: string) => void; clearSearch: () => void } | null>(null)

// Controls state
// What is in view unless the person chooses a radius, or the mode of the
// narrowing in force; the choice itself is not stored anywhere
const searchRadius = ref<MapArea>(areaMode(props.narrowing))
// Leaflet itself, once loaded
let leaflet: typeof import('leaflet') | null = null
const radiusCircle = shallowRef<LeafletCircle | null>(null)
// Where a radius is counted from: where the person last put the map, not
// wherever the map has since moved by itself
let radiusAt: { lat: number; lng: number } | null = props.narrowing?.kind === 'near'
  ? { lat: props.narrowing.lat, lng: props.narrowing.lng }
  : null
const venueMarkers = shallowRef<Map<string, LeafletMarker>>(new Map())

// The radius choices, with the one in force when a link carries another
const radiusChoices = computed(() => {
  const choices = [5, 10, 15, 25, 50, 100]
  const mode = searchRadius.value
  return mode === 'view' || choices.includes(mode) ? choices : [...choices, mode].sort((x, y) => x - y)
})

// Whose move the map is making
const moves = moveTracker()

// A hidden map (a folded section, another tab, a narrower layout) has no size.
// Leaflet still answers a window resize there with an empty view, which must
// never reach the list.
function canReport(): boolean {
  const el = mapContainer.value
  return hasSize(el ? { width: el.offsetWidth, height: el.offsetHeight } : null)
}

// The person chose a place in the map's own search or asked for their location
function centerMapAt(lat: number, lng: number, name?: string) {
  if (!map.value) return
  moves.use()
  map.value.setView([lat, lng], 15)
  // A radius counts from the place chosen at once; the view is reported when the move ends
  if (searchRadius.value !== 'view') {
    radiusAt = { lat, lng }
    updateRadiusCircle()
    report(true)
  }
  if (name && locationSearchRef.value) {
    locationSearchRef.value.setQuery(name.split(',')[0] || name)
  }
}

function handleLocationSelect(result: { lat: number; lng: number; name: string }) {
  centerMapAt(result.lat, result.lng, result.name)

  // If this is a venue (name starts with 📍), find and highlight it
  if (result.name.startsWith('📍')) {
    const venueName = result.name.replace('📍 ', '')
    const venue = props.venues.find(v => v.name === venueName)
    if (venue) {
      const marker = venueMarkers.value.get(venue.id)
      if (marker) {
        marker.openPopup()
      }
    }
  }
}

function handleLocate(coords: { lat: number; lng: number; name?: string }) {
  centerMapAt(coords.lat, coords.lng, coords.name || 'My Location')
}

function handleLocateError(message: string) {
  alert(message + ' Please search for a location instead.')
}

// The circle is the radius in force: round where it is counted from. In
// visible mode the view is the area and there is none.
function updateRadiusCircle() {
  if (radiusCircle.value) {
    radiusCircle.value.remove()
    radiusCircle.value = null
  }
  if (!map.value || !leaflet || searchRadius.value === 'view' || !radiusAt) return

  // Miles to meters conversion
  radiusCircle.value = leaflet.circle([radiusAt.lat, radiusAt.lng], {
    radius: searchRadius.value * 1609.34,
    // Coloured by .look-radius, so it follows light and dark
    className: 'look-radius',
    fillOpacity: 0.08,
    weight: 2,
    // The map under it stays draggable and its markers clickable
    interactive: false,
  }).addTo(map.value as LeafletMap)
}

function viewNow() {
  const bounds = map.value!.getBounds()
  return { north: bounds.getNorth(), south: bounds.getSouth(), east: bounds.getEast(), west: bounds.getWest() }
}

// Say what the map counts now. A radius moves with the person's move only, so
// a move the map made by itself reports the same circle again.
function report(byPerson: boolean) {
  if (!map.value || !canReport()) return
  if (searchRadius.value !== 'view') {
    const centre = radiusCentre(radiusAt, map.value.getCenter(), byPerson)
    if (centre !== radiusAt) {
      radiusAt = { lat: centre.lat, lng: centre.lng }
      updateRadiusCircle()
    }
  }
  const area = areaReported(searchRadius.value, viewNow(), radiusAt)
  if (area) emit('area', area, byPerson)
}

// The person chose what the map counts: what is in view, or a radius round its middle
function onRadiusChange(newRadius: MapArea) {
  searchRadius.value = newRadius
  radiusAt = null
  if (map.value && newRadius !== 'view') {
    const centre = map.value.getCenter()
    radiusAt = { lat: centre.lat, lng: centre.lng }
  }
  updateRadiusCircle()
  report(true)
}

// The person asked for what the map counts now, without moving it
defineExpose({ listShown: () => onRadiusChange(searchRadius.value) })

// The narrowing changed somewhere else (cleared from the notice, another
// panel): the control and the circle follow what is in force
watch(() => props.narrowing, (narrowing) => {
  if (narrowing === undefined) return
  if (narrowing?.kind === 'near') {
    searchRadius.value = narrowing.miles
    radiusAt = { lat: narrowing.lat, lng: narrowing.lng }
  } else {
    // Cleared, the mode stays as chosen with no circle until the map is next moved
    if (narrowing) searchRadius.value = 'view'
    radiusAt = null
  }
  updateRadiusCircle()
})

// Where to open: on the narrowing in force, else where the map was left
const savedBounds = ref<MapBounds | null>(props.narrowing ? areaView(props.narrowing) : props.openOn ?? null)
if (import.meta.client && props.persistKey && !props.narrowing) {
  try {
    const saved = localStorage.getItem(props.persistKey)
    if (saved) {
      savedBounds.value = JSON.parse(saved)
    }
  } catch {
    // Ignore parse errors
  }
}

function saveBounds(bounds: MapBounds) {
  if (import.meta.client && props.persistKey) {
    localStorage.setItem(props.persistKey, JSON.stringify(bounds))
  }
}

const mapContainer = ref<HTMLElement | null>(null)
// Leaflet's objects are held as they are: wrapped by Vue, a marker's label loses
// track of its map and zooming throws
const map = shallowRef<LeafletMap | null>(null)
let resizeObserver: ResizeObserver | undefined
// Mounting waits on imports and a location lookup; the map can be gone by then
let unmounted = false

// Whether the markers can be tabbed to. It can change on a live map: the
// sidebar's map has a venue list beside it in place and none when shown bigger.
function setMarkerTabStops(on: boolean) {
  for (const marker of venueMarkers.value.values()) {
    const icon = marker.getElement()
    if (!icon) continue
    icon.tabIndex = on ? 0 : -1
    if (on) icon.setAttribute('role', 'button')
    else icon.removeAttribute('role')
  }
}
watch(() => props.markerTabStops, setMarkerTabStops)

// The same map can be shown small and then large, so the wheel setting can change
watch(() => props.scrollWheelZoom, (zoom) => {
  if (!map.value) return
  if (zoom) map.value.scrollWheelZoom.enable()
  else map.value.scrollWheelZoom.disable()
})

// Filter venues with valid coordinates
const mappableVenues = computed(() =>
  props.venues.filter(v => v.latitude && v.longitude)
)

// Calculate center of all venues
const mapCenter = computed((): [number, number] => {
  const venues = mappableVenues.value
  if (venues.length === 0) return [42.32, -72.63] // Default: Northampton area

  const avgLat = venues.reduce((sum, v) => sum + (v.latitude || 0), 0) / venues.length
  const avgLng = venues.reduce((sum, v) => sum + (v.longitude || 0), 0) / venues.length
  return [avgLat, avgLng]
})

const colorMode = useColorMode()
let tiles: TileLayer | null = null

function tileUrl(dark: boolean): string {
  // CARTO serves "API key required" placeholder tiles without a key
  const cartoKey = useRuntimeConfig().public.cartoApiKey
  // Voyager (made grey in the styles below) and Dark Matter: one grey design in
  // two tones, under our own pins. {r} asks for sharp tiles on sharp screens.
  return `https://basemaps.cartocdn.com/rastertiles/${dark ? 'dark_all' : 'voyager'}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`
}
watch(() => colorMode.value, mode => tiles?.setUrl(tileUrl(mode === 'dark')))

function popupElement(venue: Venue): HTMLElement {
  const box = document.createElement('div')
  const name = document.createElement('strong')
  name.textContent = venue.name
  box.append(name)
  for (const line of [venue.address, venue.city]) {
    if (!line) continue
    box.append(document.createElement('br'), line)
  }
  const link = document.createElement('a')
  link.href = `/venues/${encodeURIComponent(venue.slug)}`
  link.textContent = 'View venue'
  box.append(document.createElement('br'), link)
  return box
}

// The links in labels and popups are not the router's own. Opened by it, the page
// being left is remembered: where its map was, and its filters.
function openLink(event: globalThis.MouseEvent) {
  const path = pathToOpen(event)
  if (!path) return
  event.preventDefault()
  void navigateTo(path)
}

// Dots mode: the pointed-at and selected dots are yellow and larger, and the
// selected one carries a small label. The map moves only to bring a selected
// dot into view.
let label: Tooltip | null = null
const OFFSETS: Record<LabelSide, [number, number]> = { top: [0, -10], bottom: [0, 10], left: [-10, 0], right: [10, 0] }
function showPins() {
  if (!map.value || !leaflet) return
  for (const [id, marker] of venueMarkers.value) {
    const el = marker.getElement()
    el?.classList.toggle('is-pointed', id === props.pointedId)
    el?.classList.toggle('is-selected', id === props.selectedId)
    marker.setZIndexOffset(id === props.selectedId ? 2000 : id === props.pointedId ? 1000 : 0)
  }
  const selected = props.selectedId ? venueMarkers.value.get(props.selectedId) : undefined
  const content = props.selectedId ? props.pinLabel?.(props.selectedId) : null
  if (!selected || !content) {
    label?.remove()
    label = null
    return
  }
  label?.remove()
  const at = selected.getLatLng()
  const open = (direction: LabelSide) => {
    label?.remove()
    label = leaflet!.tooltip({ direction, permanent: true, interactive: true, opacity: 1, offset: OFFSETS[direction], className: 'look-pin-label' })
      .setLatLng(at)
      .setContent(pinLabelElement(content))
      .addTo(map.value as LeafletMap)
  }
  // Placed above first to learn its size, then moved to the side that stays on
  // the map and covers the fewest other pins
  open('top')
  const el = label?.getElement()
  if (el) {
    const point = map.value.latLngToContainerPoint(at)
    const others = [...venueMarkers.value.entries()]
      .filter(([id]) => id !== props.selectedId)
      .map(([, m]) => map.value!.latLngToContainerPoint(m.getLatLng()))
    const box = map.value.getSize()
    const side = labelSide(point, { width: el.offsetWidth, height: el.offsetHeight }, others, { width: box.x, height: box.y })
    if (side !== 'top') open(side)
  }
  // A label with a link in it, not a tooltip: the role would hide the link's purpose
  label?.getElement()?.removeAttribute('role')
  if (!map.value.getBounds().contains(selected.getLatLng())) {
    moves.automatic()
    map.value.panTo(selected.getLatLng())
  }
}
watch(() => [props.pointedId, props.selectedId], () => {
  if (props.dots) showPins()
})

function textElement(text: string): HTMLElement {
  const el = document.createElement('span')
  el.textContent = text
  return el
}

// A marker for each venue. Dots mode places them again when the venues change
// (the page's filters), without moving the map.
function placeMarkers() {
  const L = leaflet
  if (!L || !map.value) return
  for (const marker of venueMarkers.value.values()) marker.remove()
  venueMarkers.value.clear()
  for (const venue of mappableVenues.value) {
    if (!venue.latitude || !venue.longitude) continue
    if (props.dots) {
      const marker = L.marker([venue.latitude, venue.longitude], {
        keyboard: props.markerTabStops,
        title: venue.name,
        icon: L.divIcon({ className: 'look-pin', iconSize: [16, 16] }),
      })
        .addTo(map.value as LeafletMap)
        .on('click', () => emit('pick', venue.id))
      venueMarkers.value.set(venue.id, marker)
      continue
    }
    const marker = L.marker([venue.latitude, venue.longitude], {
      keyboard: props.markerTabStops,
      icon: L.divIcon({ className: 'look-pin', iconSize: [16, 16], popupAnchor: [0, -8] }),
    })
      .addTo(map.value as LeafletMap)
      // Built from text: a venue's name and address are never read as markup
      .bindPopup(() => popupElement(venue))
      .bindTooltip(textElement(venue.name), {
        permanent: false,
        direction: 'top',
        offset: [0, -8],
        className: 'venue-label',
      })
    // Named for screen readers; a title would add the browser's hover tooltip
    // on top of the name label above
    marker.getElement()?.setAttribute('aria-label', venue.name)
    venueMarkers.value.set(venue.id, marker)
  }
}
watch(() => props.venues, () => {
  if (!props.dots || !map.value) return
  placeMarkers()
  showPins()
})

onMounted(async () => {
  // Only run on client
  if (!import.meta.client) return

  const L = await import('leaflet')
  leaflet = L
  await import('leaflet/dist/leaflet.css')

  if (!mapContainer.value || unmounted) return

  // Initialize map - use saved bounds if available to avoid pan animation (unless forceCenter is true)
  if (savedBounds.value && !props.forceCenter) {
    const savedBoundsObj = L.latLngBounds(
      [savedBounds.value.south, savedBounds.value.west],
      [savedBounds.value.north, savedBounds.value.east]
    )
    map.value = L.map(mapContainer.value, { scrollWheelZoom: props.scrollWheelZoom }).fitBounds(savedBoundsObj)
  } else {
    const zoom = mappableVenues.value.length > 1 ? 10 : 16
    let centerLat = mapCenter.value[0]
    const centerLng = mapCenter.value[1]

    // For single venue, offset the latitude to account for marker icon height
    if (mappableVenues.value.length === 1) {
      // Default Leaflet marker is 41px tall, anchor point is at bottom
      // We want to shift the view down so the marker appears centered
      // At zoom 16: 1 degree latitude ≈ 6700 pixels
      // So 20 pixels (half the marker height) ≈ 20/6700 ≈ 0.003 degrees
      centerLat = centerLat - 0.0010  // Shift center south by ~20 pixels
    }

    map.value = L.map(mapContainer.value, { scrollWheelZoom: props.scrollWheelZoom }).setView(
      [centerLat, centerLng],
      zoom
    )
  }

  // CARTO's tiles: Voyager in grey, Dark Matter in dark mode (tileUrl)
  tiles = L.tileLayer(tileUrl(colorMode.value === 'dark'), {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20
  }).addTo(map.value as LeafletMap)

  // What the person does to the map, as it starts. Registered before anything
  // below waits, so a drag made during the location lookup is known.
  const mapEl = mapContainer.value
  const note = (event: Event) => {
    const target = event.target instanceof HTMLElement ? event.target : null
    const used = isMapUse({
      type: event.type,
      keyCode: event instanceof KeyboardEvent ? event.keyCode : undefined,
      modified: event instanceof KeyboardEvent ? event.altKey || event.ctrlKey || event.metaKey : undefined,
      touches: 'touches' in event ? (event as unknown as { touches: { length: number } }).touches.length : undefined,
      onMap: target === mapEl,
      onZoomButton: !!target?.closest('.leaflet-control-zoom a'),
      onControl: !!target?.closest('.leaflet-control'),
      wheelZooms: props.scrollWheelZoom,
    })
    if (used) moves.use()
  }
  for (const type of ['click', 'dblclick', 'wheel', 'touchstart', 'keydown']) {
    mapEl.addEventListener(type, note, { capture: true, passive: true })
  }
  // Focus landing on a marker or control can pan the map to show it
  mapEl.addEventListener('focusin', (event) => {
    if (event.target !== mapEl) moves.automatic()
  })
  map.value.on('dragstart', () => moves.use())
  map.value.on('boxzoomstart', () => moves.use())
  // A popup making room for itself, and the box changing size
  map.value.on('autopanstart', () => moves.automatic())
  map.value.on('resize', () => moves.resized())

  placeMarkers()

  // If no saved bounds, fit to venues or user location
  if (!savedBounds.value && mappableVenues.value.length > 1) {
    // Fit bounds to show all markers if multiple venues
    const bounds = L.latLngBounds(
      mappableVenues.value.map(v => [v.latitude!, v.longitude!] as [number, number])
    )
    map.value.fitBounds(bounds, { padding: [30, 30] })

    // Try to center on user's approximate location via IP geolocation (no permissions needed)
    const currentMap = map.value
    try {
      const response = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(3000) })
      if (response.ok) {
        const data = await response.json()
        if (data.latitude && data.longitude) {
          const userLat = data.latitude
          const userLng = data.longitude

          // Find the closest venue to the user
          let closestVenue: typeof mappableVenues.value[0] | null = null
          let closestDistance = Infinity
          for (const v of mappableVenues.value) {
            if (!v.latitude || !v.longitude) continue
            const latDiff = v.latitude - userLat
            const lngDiff = v.longitude - userLng
            const distance = Math.sqrt(latDiff * latDiff + lngDiff * lngDiff)
            if (distance < closestDistance) {
              closestDistance = distance
              closestVenue = v
            }
          }

          // Only recenter if user is reasonably close to any venue (within ~100 miles / ~1.5 degrees)
          // Not once the person has moved the map themselves
          if (closestVenue && closestDistance < 1.5 && currentMap && !moves.byPerson()) {
            moves.automatic()
            // Create bounds that include user location and closest venue
            const bounds = L.latLngBounds([
              [userLat, userLng],
              [closestVenue.latitude!, closestVenue.longitude!],
            ])
            currentMap.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 })
          }
        }
      }
    } catch {
      // IP geolocation failed - keep default view
    }
  }

  // Removed while the lookup was awaited: nothing more to set up or watch
  if (unmounted) return

  // Show/hide labels based on zoom level using CSS class
  const LABEL_MIN_ZOOM = 11

  function updateLabelVisibility() {
    if (!mapEl || !map.value) return
    const showLabels = map.value.getZoom() >= LABEL_MIN_ZOOM
    mapEl.classList.toggle('show-labels', showLabels)
  }

  function handleBoundsChange() {
    if (!map.value || !canReport() || !moves.savesView()) return
    const bounds = map.value.getBounds()
    saveBounds({
      north: bounds.getNorth(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      west: bounds.getWest(),
    })
  }

  updateLabelVisibility()
  updateRadiusCircle()
  // Where it opened: nobody's move
  report(false)
  if (props.dots) showPins()
  emit('ready')

  // Leaflet only notices the window changing size, not its own box
  if (typeof ResizeObserver !== 'undefined') {
    // A hidden map has no size, and nothing to tell Leaflet. The move a new size
    // causes is reported after the 'resize' that marks it as nobody's.
    resizeObserver = new ResizeObserver(() => {
      if (canReport()) map.value?.invalidateSize({ debounceMoveend: true })
    })
    resizeObserver.observe(mapEl)
  }

  map.value.on('zoomend', () => {
    updateLabelVisibility()
  })
  // A zoom ends in a move too, so this is every change of view
  map.value.on('moveend', () => {
    handleBoundsChange()
    report(moves.byPerson())
    moves.ended()
  })
})

onUnmounted(() => {
  unmounted = true
  resizeObserver?.disconnect()
  if (map.value) {
    closeMap(map.value)
  }
})
</script>

<template>
  <div
    v-if="dots || mappableVenues.length > 0"
    class="venue-map-container"
    :class="{ 'is-dots': dots }"
    @click.capture="openLink"
  >
    <!-- Map Controls -->
    <div
      v-if="showControls"
      class="map-controls"
    >
      <!-- Search Input -->
      <div class="search-container">
        <MapLocationSearch
          ref="locationSearchRef"
          :venues="venues"
          placeholder="Search the map"
          @select="handleLocationSelect"
        />
      </div>

      <!-- Locate Me Button -->
      <MapLocateButton
        @locate="handleLocate"
        @error="handleLocateError"
      />

      <!-- Radius Select with Label -->
      <div class="radius-wrapper">
        <label class="radius-label">Area:</label>
        <select
          :value="searchRadius"
          class="radius-select"
          title="Filter venues by area"
          @change="onRadiusChange(($event.target as HTMLSelectElement).value === 'view' ? 'view' : Number(($event.target as HTMLSelectElement).value))"
        >
          <option value="view">
            Visible map
          </option>
          <option
            v-for="r in radiusChoices"
            :key="r"
            :value="r"
          >
            {{ r }} mi radius
          </option>
        </select>
      </div>
    </div>

    <div
      ref="mapContainer"
      class="venue-map"
    />
  </div>
  <div
    v-else
    class="no-map"
  >
    <p>No venue locations available to display.</p>
  </div>
</template>

<style>
/* Voyager without its colour: its labels and roads read better than the paler
   grey styles, and our pins and yellow stay the only colour on the map. Dark
   Matter is grey already. */
.venue-map-container .leaflet-tile-pane {
  filter: grayscale(1) contrast(1.05);
}

.dark .venue-map-container .leaflet-tile-pane {
  filter: none;
}
</style>

<style scoped>

.venue-map-container {
  border-radius: 0.5rem;
  overflow: visible;
  border: 1px solid var(--look-line);
  margin-bottom: 1.5rem;
  position: relative;
}

.venue-map {
  height: 400px;
  width: 100%;
  border-radius: 0 0 0.5rem 0.5rem;
  overflow: hidden;
}

/* Map Controls */
.map-controls {
  display: flex;
  gap: 0.5rem;
  padding: 0.5rem;
  background: var(--look-paper);
  border-bottom: 1px solid var(--look-line);
  align-items: center;
  position: relative;
  z-index: 1000;
}

.search-container {
  flex: 1;
  position: relative;
}

.radius-wrapper {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  background: var(--look-paper);
  border: 1px solid var(--look-line);
  border-radius: 0.375rem;
  padding-left: 0.5rem;
  flex-shrink: 0;
}

.radius-label {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--look-mute);
  white-space: nowrap;
}

.radius-select {
  padding: 0.5rem 0.5rem 0.5rem 0;
  border: none;
  font-size: 0.875rem;
  background: transparent;
  color: var(--look-ink);
  cursor: pointer;
}

.radius-select:focus {
  outline: none;
}

.radius-wrapper:focus-within {
  border-color: var(--look-ink);
  outline: 3px solid var(--look-focus);
  outline-offset: 2px;
}

.no-map {
  padding: 2rem;
  text-align: center;
  color: var(--look-mute);
  background: var(--look-soft);
  border-radius: 0.5rem;
  margin-bottom: 1.5rem;
}

/* Dots mode fills the box it is given */
.venue-map-container.is-dots {
  height: 100%;
  margin: 0;
  border: 0;
  border-radius: 0;
}

.is-dots .venue-map {
  height: 100%;
  border-radius: 0;
}

/* Fix Leaflet popup styling */
:deep(.leaflet-popup-content) {
  margin: 0.75rem;
}

/* Leaflet draws popups and their tips white; these follow light and dark */
:deep(.leaflet-popup-content-wrapper),
:deep(.leaflet-popup-tip) {
  background: var(--look-paper);
  color: var(--look-ink);
}

:deep(.leaflet-popup-close-button) {
  color: var(--look-mute);
}

:deep(.leaflet-popup-content a) {
  color: var(--look-ink);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: var(--look-link);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
}

:deep(.leaflet-tooltip.venue-label::before) {
  border-top-color: var(--look-line);
}

/* Venue label styling - hidden by default, shown when zoomed in */
:deep(.venue-label) {
  background: var(--look-paper);
  color: var(--look-ink);
  border: 1px solid var(--look-line);
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  box-shadow: 0 1px 3px color-mix(in srgb, var(--look-ink) 12%, transparent);
  opacity: 0;
  pointer-events: none;
}

/* Show labels when map has show-labels class */
.venue-map.show-labels :deep(.venue-label) {
  opacity: 1;
  pointer-events: auto;
}
</style>
