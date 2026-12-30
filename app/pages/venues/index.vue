<script setup lang="ts">
import { nextTick } from 'vue'
import { areaMapView, type MapBounds } from '~/lib/area'
import { boundsArea, inMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'
import { venueLinksHtml, type VenueLinkGroup } from '~/lib/venueLinks'
import type { PinLabel } from '~/lib/venuePins'
import {
  DEFAULT_VENUE_FILTERS,
  filterVenues,
  fittedView,
  kindLabel,
  mapView,
  mapViewToOpen,
  sortVenues,
  venueFiltersSet,
  townNames,
  venuesHeadline,
  viewOfPlaces,
  type KeptMapView,
  type VenueFilters,
  type VenueListing,
  type VenueSection,
} from '~/lib/venuesPage'

// The list and the map share the whole window
definePageMeta({ fullWidth: true })

const { data: response } = await useFetch<{ venues: VenueListing[] }>('/api/venues')

// Every venue the visitor may see, in every area. The visitor's area only
// decides where the map opens: moving the map (on wide screens, where the list
// follows it) or ticking towns finds venues anywhere. The map is rebuilt when
// the area changes. It neither reads nor saves the map position the other maps
// share, so it cannot pull that position toward another city.
const { areas, areaSlug } = useArea()
const shownArea = computed(() => areas.value.find(a => a.slug === areaSlug.value) ?? null)
const allVenues = computed(() => response.value?.venues || [])
// Where the visitor left the map, kept for the visit so coming back from a
// venue page finds it there. A step in from the area's whole radius the
// first time, or in another area, so the map opens on its towns.
const keptView = useState<KeptMapView | null>('venues-map-view', () => null)
const openOn = computed(() => mapViewToOpen(keptView.value, areaSlug.value, areaMapView(shownArea.value, 0.7)))

// The list above needs a script, so the server writes a plain link to every public
// venue page into a <noscript> block for readers without one. It is the same for
// everyone (the signed-out rules, whoever is signed in) and is not sent in the
// page's data.
if (import.meta.server) {
  try {
    const { groups } = await $fetch<{ groups: VenueLinkGroup[] }>('/api/venues/links')
    const html = venueLinksHtml(groups)
    if (html) useHead({ noscript: [{ innerHTML: html, tagPosition: 'bodyClose' }] })
  } catch {
    // The page still renders without the links
  }
}

// The page's own filters: ticking a town here leaves the home page alone
const filters = useState<VenueFilters>('venue-page-filters', () => ({ ...DEFAULT_VENUE_FILTERS }))
const query = ref('')
const { favorites } = useFavorites()
const { loggedIn } = useUserSession()
const favoriteIds = computed(() => new Set(loggedIn.value ? favorites.value.venues.map(v => v.id) : []))
const effective = computed<VenueFilters>(() => loggedIn.value ? filters.value : { ...filters.value, mineOnly: false })

// Remembered on this device: whether the filters are open, and the map's size
type MapMode = 'normal' | 'wide' | 'hidden'
const filtersOpen = ref(false)
const mapMode = ref<MapMode>('normal')
const PANEL_KEY = 'venuesFiltersOpen'
const MAP_KEY = 'venuesMapMode'
onMounted(() => {
  try {
    filtersOpen.value = localStorage.getItem(PANEL_KEY) === 'true'
    const mode = localStorage.getItem(MAP_KEY)
    if (mode === 'wide' || mode === 'hidden') mapMode.value = mode
  } catch {
    // Private browsing: the defaults
  }
})
watch(filtersOpen, (open) => {
  try { localStorage.setItem(PANEL_KEY, String(open)) } catch { /* not kept */ }
})
watch(mapMode, (mode) => {
  try { localStorage.setItem(MAP_KEY, mode) } catch { /* not kept */ }
})

// Phones: the list or the map, and the filters in a sheet
const phoneView = ref<'list' | 'map'>('list')
const sheetOpen = ref(false)
// Wide screens (lg) have the filters beside the list and the map always on.
// What shows at each width is CSS's, so the first paint is right; this is for
// what a press does.
const isWide = ref(false)
let wideQuery: ReturnType<typeof window.matchMedia> | undefined
const onWide = (q: { matches: boolean }) => { isWide.value = q.matches }
// The box the map has on a phone (65dvh, in the styles below)
const phoneBox = ref({ width: 0, height: 0 })
const listEl = ref<HTMLElement | null>(null)
onMounted(() => {
  phoneBox.value = { width: listEl.value?.clientWidth ?? 0, height: window.innerHeight * 0.65 }
  wideQuery = window.matchMedia('(min-width: 1024px)')
  onWide(wideQuery)
  wideQuery.addEventListener('change', onWide)
})
onUnmounted(() => wideQuery?.removeEventListener('change', onWide))

// What the map shows narrows the list. A phone shows one or the other, and its
// list goes by where the map is or would open, so the two always agree.
const mapArea = ref<MapAreaFilter | null>(null)
// Phones: every venue that matches, wherever it is, with the map fitted to them.
// From "Show all", or from naming a town or venue, until the map is next moved.
const everywhere = ref(filters.value.towns.length > 0)
const refits = ref(0)
function showEverywhere(on: boolean) {
  everywhere.value = on
  // A map already open is opened again to fit
  refits.value++
}
watch(() => filters.value.towns.length > 0 || query.value.trim() !== '', showEverywhere)
const listArea = computed<MapAreaFilter | null>(() => {
  if (isWide.value) return mapMode.value === 'hidden' ? null : mapArea.value
  return everywhere.value || !openOn.value ? null : boundsArea(fittedView(openOn.value, phoneBox.value))
})
// The area whose map the person has moved, for the visit like the view itself
const movedFrom = useState<string | null>('venues-map-moved', () => null)
function onMapArea(area: MapAreaFilter, byPerson: boolean) {
  mapArea.value = area
  if (byPerson) {
    viewBeforeTowns.value = null
    movedFrom.value = areaSlug.value
  }
  if (!isWide.value && everywhere.value) {
    // Fitted to everything found: not a place to come back to
    if (!byPerson) return
    everywhere.value = false
  }
  const view = mapView(area)
  if (view) keptView.value = { area: areaSlug.value, view }
}

const filtered = computed(() => sortVenues(filterVenues(allVenues.value, effective.value, { query: query.value, favoriteIds: favoriteIds.value })))
const venues = computed(() => {
  const area = listArea.value
  return area ? filtered.value.filter(v => inMapArea(v, area)) : filtered.value
})
// For the note about a guessed area: the list looks there, as the map opened, not
// somewhere the person has moved the map to, searched for or ticked
const showsOwnArea = computed(() => !!listArea.value && movedFrom.value !== areaSlug.value
  && !filters.value.towns.length && !query.value.trim())
const offMap = computed(() => filtered.value.length - venues.value.length)

// Wide screens: ticking a town that is off the map moves the map to it, or the
// list beside it would be empty. Unticking the last one goes back to where the
// map was, unless the person has moved it since.
const wideMap = ref<{ showView: (view: MapBounds, padding?: number) => void } | null>(null)
const viewBeforeTowns = useState<KeptMapView | null>('venues-map-before-towns', () => null)
function showTowns() {
  const view = viewOfPlaces(filtered.value, mapArea.value)
  if (!view) return
  const now = mapArea.value ? mapView(mapArea.value) : null
  if (now && !viewBeforeTowns.value) viewBeforeTowns.value = { area: areaSlug.value, view: now }
  wideMap.value?.showView(view, 30)
}
watch(() => filters.value.towns, (towns) => {
  if (!isWide.value) return
  if (towns.length) return showTowns()
  const before = viewBeforeTowns.value
  viewBeforeTowns.value = null
  if (before && before.area === areaSlug.value) wideMap.value?.showView(before.view)
}, { flush: 'post' })
// The map opened (or was shown again) away from towns ticked already
async function onWideMapReady() {
  // It starts reporting its moves just after it says it is ready
  await nextTick()
  if (isWide.value && filters.value.towns.length && !venues.value.length) showTowns()
}

const headline = computed(() => venuesHeadline(effective.value, { count: venues.value.length, onMap: Boolean(listArea.value), names: townNames(allVenues.value) }))
const headlineText = computed(() => headline.value.map(p => typeof p === 'string' ? p : p.text).join(''))
const setCount = computed(() => venueFiltersSet(effective.value))
const filtersLabel = computed(() => setCount.value ? `Filters (${setCount.value})` : 'Filters')

const panel = ref<{ showSection: (s: VenueSection) => void } | null>(null)
const sheetPanel = ref<{ showSection: (s: VenueSection) => void } | null>(null)

// A part of the sentence opens the filters at its section
async function openFilters(section?: VenueSection) {
  if (isWide.value) filtersOpen.value = true
  else sheetOpen.value = true
  if (!section) return
  await nextTick()
  // The sheet animates in, so wait for it to be laid out
  setTimeout(() => (isWide.value ? panel.value : sheetPanel.value)?.showSection(section), isWide.value ? 0 : 250)
}

function toggleFilters() {
  if (isWide.value) filtersOpen.value = !filtersOpen.value
  else sheetOpen.value = true
}

function clearFilters() {
  filters.value = { ...DEFAULT_VENUE_FILTERS }
  query.value = ''
}

// Pointing at a row lights its pin; pressing one selects it on the map
const pointedId = ref<string | null>(null)
// Kept for the visit too, so the venue just looked at is still picked out
const selectedId = useState<string | null>('venues-selected', () => null)

function onPoint(id: string, on: boolean) {
  if (on) pointedId.value = id
  else if (pointedId.value === id) pointedId.value = null
}

function selectFromList(venue: VenueListing) {
  selectedId.value = selectedId.value === venue.id ? null : venue.id
  // Phones: a card pressed in the list opens the map on it
  if (!isWide.value && selectedId.value) phoneView.value = 'map'
}

// Pressing a pin selects its venue and brings its row into view
async function selectFromMap(id: string) {
  selectedId.value = id
  if (!isWide.value) return
  await nextTick()
  document.querySelector(`[data-venue-id="${globalThis.CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

const byId = computed(() => new Map(allVenues.value.map(v => [v.id, v])))
const selectedVenue = computed(() => selectedId.value ? byId.value.get(selectedId.value) ?? null : null)
// A venue no longer in the list is no longer selected or lit
watch(venues, (list) => {
  if (selectedId.value && !list.some(v => v.id === selectedId.value)) selectedId.value = null
  if (pointedId.value && !list.some(v => v.id === pointedId.value)) pointedId.value = null
})

function pinLabel(id: string): PinLabel | null {
  const v = byId.value.get(id)
  if (!v) return null
  return {
    name: v.name,
    line: [v.city, kindLabel(v.venueType).toLowerCase()].filter(Boolean).join(', '),
    links: [{ href: `/venues/${encodeURIComponent(v.slug)}`, text: 'Venue page' }],
  }
}
// Phones show the selected venue's card under the map instead
const noLabel = () => null

// Phones: swiping the card under the map moves to the next nearest venue
function nearestTo(from: VenueListing, step: 1 | -1): VenueListing | null {
  if (from.latitude == null || from.longitude == null) return null
  const others = venues.value
    .filter(v => v.latitude != null && v.longitude != null)
    .map(v => ({ v, d: (v.latitude! - from.latitude!) ** 2 + (v.longitude! - from.longitude!) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .map(x => x.v)
  const at = others.findIndex(v => v.id === from.id)
  return others[(at + step + others.length) % others.length] ?? null
}
let touchX: number | null = null
function onCardTouchStart(event: Event) {
  touchX = (event as unknown as { touches: ArrayLike<{ clientX: number }> }).touches[0]?.clientX ?? null
}
function onCardTouchEnd(event: Event) {
  const end = (event as unknown as { changedTouches: ArrayLike<{ clientX: number }> }).changedTouches[0]?.clientX
  const from = selectedVenue.value
  if (touchX == null || end == null || !from) return
  const moved = end - touchX
  touchX = null
  if (Math.abs(moved) < 50) return
  const next = nearestTo(from, moved < 0 ? 1 : -1)
  if (next) selectedId.value = next.id
}

const config = useRuntimeConfig()
const canonicalUrl = `${config.public.siteUrl}/venues`
const { regionName } = useCurrentRegion()

useSeoMeta({
  title: 'Venues - AroundHere.live',
  description: () => `Bars, clubs, theaters and concert halls in ${regionName.value}, and what's coming up at each.`,
  ogTitle: 'Local venues - AroundHere.live',
  ogDescription: 'Bars, clubs, theaters and concert halls near you, and what\'s coming up at each.',
  ogUrl: canonicalUrl,
  ogType: 'website',
  ogImage: `${config.public.siteUrl}/og-image-venues.png?v=2`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  twitterCard: 'summary_large_image',
  twitterTitle: 'Local venues - AroundHere.live',
  twitterDescription: 'Bars, clubs, theaters and concert halls near you, and what\'s coming up at each.',
  twitterImage: `${config.public.siteUrl}/og-image-venues.png?v=2`,
})

useHead({
  link: [{ rel: 'canonical', href: canonicalUrl }],
})
</script>

<template>
  <div
    class="venues-page"
    :class="[`map-${mapMode}`, { 'filters-open': filtersOpen }]"
  >
    <aside
      v-if="filtersOpen"
      class="venues-panel hidden lg:block"
      aria-label="Filters"
    >
      <button
        type="button"
        class="look-link"
        @click="filtersOpen = false"
      >
        Hide filters
      </button>
      <VenueFiltersPanel
        ref="panel"
        v-model="filters"
        :venues="allVenues"
        :home-slug="areaSlug"
        :favorite-ids="favoriteIds"
      />
    </aside>

    <div
      ref="listEl"
      class="venues-list"
    >
      <AreaNote
        list="venues"
        :shown="showsOwnArea"
      />
      <!-- Phones read the sentence as plain words; its buttons are for wider screens -->
      <h1 class="sr-only lg:hidden">
        {{ headlineText }}
      </h1>
      <h1
        class="venues-headline hidden lg:block"
      >
        <template
          v-for="(part, index) in headline"
          :key="index"
        >
          <span
            v-if="typeof part === 'string'"
            class="relative"
          >{{ part }}</span>
          <button
            v-else
            type="button"
            class="look-part"
            @click="openFilters(part.section)"
          >
            {{ part.text }}<UIcon
              name="i-heroicons-chevron-down-20-solid"
              class="look-part-arrow"
              aria-hidden="true"
            />
          </button>
        </template>
      </h1>
      <p
        class="venues-headline-phone lg:hidden"
        aria-hidden="true"
      >
        {{ headlineText }}
      </p>

      <div class="venues-tools">
        <UInput
          v-model="query"
          class="venues-find"
          placeholder="Find a venue"
          aria-label="Find a venue"
          icon="i-heroicons-magnifying-glass"
        />
        <UButton
          color="neutral"
          variant="outline"
          :aria-expanded="isWide ? filtersOpen : sheetOpen"
          @click="toggleFilters"
        >
          {{ filtersLabel }}
        </UButton>
        <div
          class="venues-switch"
          role="group"
          aria-label="Show as"
        >
          <button
            type="button"
            :aria-pressed="phoneView === 'list'"
            @click="phoneView = 'list'"
          >
            List
          </button>
          <button
            type="button"
            :aria-pressed="phoneView === 'map'"
            @click="phoneView = 'map'"
          >
            Map
          </button>
        </div>
      </div>

      <p
        class="venues-status"
        role="status"
      >
        <template v-if="offMap > 0">
          {{ offMap }} more outside the map's view.
          <span class="hidden lg:inline">Move the map to see them.</span>
          <button
            type="button"
            class="look-link lg:hidden"
            @click="showEverywhere(true)"
          >
            Show all
          </button>
        </template>
      </p>

      <div
        :class="{ 'max-lg:hidden': phoneView === 'map' }"
      >
        <p
          v-if="venues.length === 0"
          class="venues-empty"
        >
          {{ offMap > 0 ? "No venues in the map's view." : 'No venues match.' }}
          <button
            v-if="setCount || query"
            type="button"
            class="look-link"
            @click="clearFilters"
          >
            Clear the filters
          </button>
        </p>
        <ul
          v-else
          class="venues-rows"
        >
          <VenueRow
            v-for="venue in venues"
            :key="venue.id"
            :venue="venue"
            :selected="venue.id === selectedId"
            @select="selectFromList(venue)"
            @point="on => onPoint(venue.id, on)"
          />
        </ul>
      </div>

      <!-- Phones: the map, with the selected venue's card under it -->
      <div
        v-if="!isWide && phoneView === 'map'"
        class="venues-phone-map lg:hidden"
      >
        <ClientOnly>
          <VenueMap
            v-if="allVenues.length > 0"
            :key="`phone-${shownArea?.id ?? ''}-${refits}`"
            :venues="filtered"
            :open-on="everywhere ? null : openOn"
            :dots="true"
            :selected-id="selectedId"
            :pin-label="noLabel"
            :scroll-wheel-zoom="false"
            @area="onMapArea"
            @pick="selectFromMap"
          />
        </ClientOnly>
        <ul
          v-if="selectedVenue"
          class="venues-rows venues-phone-card"
          @touchstart.passive="onCardTouchStart"
          @touchend="onCardTouchEnd"
        >
          <VenueRow
            :venue="selectedVenue"
            :selected="true"
          />
        </ul>
        <p
          v-else
          class="venues-status"
        >
          Tap a dot to see the venue.
        </p>
      </div>
    </div>

    <div
      v-if="mapMode !== 'hidden'"
      class="venues-map hidden lg:block"
    >
      <div class="venues-map-controls">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          class="bg-paper"
          @click="mapMode = mapMode === 'wide' ? 'normal' : 'wide'"
        >
          {{ mapMode === 'wide' ? 'Narrower map' : 'Wider map' }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          class="bg-paper"
          @click="mapMode = 'hidden'"
        >
          Hide map
        </UButton>
      </div>
      <ClientOnly>
        <VenueMap
          v-if="allVenues.length > 0"
          ref="wideMap"
          :key="`map-${shownArea?.id ?? ''}`"
          :venues="filtered"
          :open-on="openOn"
          :dots="true"
          :marker-tab-stops="false"
          :pointed-id="pointedId"
          :selected-id="selectedId"
          :pin-label="pinLabel"
          @area="onMapArea"
          @ready="onWideMapReady"
          @pick="selectFromMap"
        />
      </ClientOnly>
    </div>
    <div
      v-else
      class="venues-map-hidden hidden lg:block"
    >
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        @click="mapMode = 'normal'"
      >
        Show map
      </UButton>
    </div>

    <USlideover
      v-model:open="sheetOpen"
      side="bottom"
      title="Filters"
      :ui="{ content: 'look-sheet', body: 'look-sheet-body', footer: 'look-sheet-footer' }"
    >
      <template #description>
        <span class="sr-only">Choose, then show the venues.</span>
      </template>
      <template #body>
        <VenueFiltersPanel
          ref="sheetPanel"
          v-model="filters"
          :venues="allVenues"
          :home-slug="areaSlug"
          :favorite-ids="favoriteIds"
        />
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="solid"
          size="lg"
          block
          class="look-tap"
          @click="sheetOpen = false"
        >
          Show {{ venues.length }} venue{{ venues.length === 1 ? '' : 's' }}
        </UButton>
      </template>
    </USlideover>
  </div>
</template>

<style scoped>
.venues-page {
  display: grid;
  gap: 1.5rem;
}

@media (min-width: 1024px) {
  .venues-page {
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    align-items: start;
  }

  .venues-page.map-wide {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
  }

  .venues-page.map-hidden {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  /* With the filters open the map narrows to about a third; the rows keep their size */
  .venues-page.filters-open {
    grid-template-columns: 16rem minmax(0, 1.3fr) minmax(0, 1fr);
  }

  .venues-page.filters-open.map-wide {
    grid-template-columns: 16rem minmax(0, 1fr) minmax(0, 1.2fr);
  }

  .venues-page.filters-open.map-hidden {
    grid-template-columns: 16rem minmax(0, 1fr) auto;
  }
}

.venues-panel {
  position: sticky;
  top: 1rem;
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  border-right: 1px solid var(--look-line);
  padding-right: 1rem;
  animation: venues-panel-in 0.18s ease-out;
}

@keyframes venues-panel-in {
  from { transform: translateX(-1rem); opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .venues-panel { animation: none; }
}

.venues-headline {
  font: 500 1.7rem/1.35 var(--font-sans);
  letter-spacing: normal;
  max-width: 40ch;
  margin: 0 0 1rem;
}

.venues-headline-phone {
  font-size: 15px;
  line-height: 1.4;
  margin: 0 0 0.75rem;
}

.venues-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 0.625rem;
  align-items: center;
}

.venues-find {
  flex: 1 1 12rem;
  max-width: 20rem;
}

/* Phones only: its display is set here, where the lg:hidden class can't reach */
.venues-switch {
  display: inline-flex;
  border: 1.5px solid var(--look-ink);
  border-radius: 0.5rem;
  overflow: hidden;
}

.venues-switch button {
  font: inherit;
  font-weight: 600;
  padding: 0.35rem 0.9rem;
  background: var(--look-paper);
  color: var(--look-ink);
  border: 0;
  cursor: pointer;
}

@media (min-width: 1024px) {
  .venues-switch { display: none; }
}

.venues-switch button[aria-pressed="true"] {
  background: var(--look-ink);
  color: var(--look-on-ink);
}

.venues-status {
  min-height: 1.25rem;
  margin: 0.5rem 0;
  font-size: 0.875rem;
  color: var(--look-mute);
}

.venues-empty {
  padding: 2rem 0;
  color: var(--look-mute);
}

.venues-rows {
  list-style: none;
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  /* Keeps a filled or outlined venue clear of the line above it */
  gap: 0.375rem 1.75rem;
  padding: 0.375rem 0 0;
  border-top: 2px solid var(--look-ink);
}

.map-wide .venues-rows {
  grid-template-columns: minmax(0, 1fr);
}

.venues-map {
  position: sticky;
  top: 1rem;
  height: calc(100dvh - 2rem);
  border: 1px solid var(--look-line);
  border-radius: 0.5rem;
  overflow: hidden;
}

.venues-map-controls {
  position: absolute;
  z-index: 500;
  top: 0.75rem;
  right: 0.75rem;
  display: flex;
  gap: 0.5rem;
}

.venues-map-hidden {
  position: sticky;
  top: 1rem;
}

.venues-phone-map {
  position: relative;
  margin-top: 0.5rem;
}

.venues-phone-map :deep(.venue-map-container) {
  height: 65dvh;
  border-radius: 0.5rem;
  overflow: hidden;
}

/* The selected venue sits over the foot of the map, in view without scrolling */
.venues-phone-card {
  position: absolute;
  z-index: 500;
  left: 0.5rem;
  right: 0.5rem;
  bottom: 0.5rem;
  border-top: 0;
  background: var(--look-paper);
  border-radius: 0.5rem;
  border: 1.5px solid var(--look-ink);
  padding: 0 0.625rem;
}

.venues-phone-card :deep(.venue-row) {
  border-bottom: 0;
  box-shadow: none;
  background: none;
  --behind-text: var(--look-paper);
}
</style>

<style>
.leaflet-tooltip.look-pin-label {
  padding: 0.75rem 0.875rem;
  background: var(--look-paper);
  color: var(--look-ink);
  border: 1.5px solid var(--look-ink);
  border-radius: 0.625rem;
  box-shadow: none;
  white-space: nowrap;
  font: 400 0.906rem/1.4 var(--font-sans);
}

.leaflet-tooltip-top.look-pin-label::before { border-top-color: var(--look-ink); }
.leaflet-tooltip-bottom.look-pin-label::before { border-bottom-color: var(--look-ink); }
.leaflet-tooltip-left.look-pin-label::before { border-left-color: var(--look-ink); }
.leaflet-tooltip-right.look-pin-label::before { border-right-color: var(--look-ink); }

.look-pin-label b {
  display: block;
  font: 700 1rem var(--font-display);
}

.look-pin-label span {
  display: block;
  color: var(--look-mute);
  margin-bottom: 0.375rem;
}

.leaflet-container .look-pin-label a {
  color: var(--look-ink);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: var(--look-link);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  text-decoration-skip-ink: none;
}
</style>
