<script setup lang="ts">
import { nextTick, useId } from 'vue'
import type { RegionGroup, CityVenues, Venue } from '~/composables/useLocationFilter'
import { movedHighlight, searchPlaces, tickState } from '~/lib/sidebar'

const props = defineProps<{
  // Data
  venuesByRegion: RegionGroup[]
  venuesByCity: CityVenues[]
  allVenues?: Venue[]
  // Selection state
  selectedRegions: string[]
  selectedCities: string[]
  selectedVenueIds: string[]
  selectedVenueObjects?: Venue[]
  // Expansion state
  expandedRegions: Set<string>
  expandedCities: Set<string>
  // Check functions
  isRegionFullySelected: (region: string) => boolean
  isRegionPartiallySelected: (region: string) => boolean
  isCityFullySelected: (city: string) => boolean
  isCityPartiallySelected: (city: string) => boolean
  // Facets for venue counts
  facets?: {
    venueCounts?: Record<string, number>
  }
  // Whether to show venue-level selection (for events) or just cities (for venues)
  showVenues?: boolean
  // Whether to show the search input
  showSearch?: boolean
  // Show the area level even when the tree holds a single area
  showAreas?: boolean
  // The search also finds towns
  searchTowns?: boolean
  // End each venue row with a link to the venue's page
  venueLinks?: boolean
  // Show chosen towns as removable chips beside the venues, whether or not the
  // tree has a row for them
  townChips?: boolean
  // The area and town ticks and town chips are not applying just now (a map is
  // deciding the place): shown greyed and not operable. Venue ticks still apply.
  placesInactive?: boolean
}>()

const emit = defineEmits<{
  'toggle-region': [region: string]
  'toggle-region-selection': [region: string]
  'toggle-city': [city: string]
  'toggle-city-selection': [city: string]
  'toggle-venue': [venueId: string]
  'select-venue': [venueId: string]
  'select-city': [city: string]
  'remove-venue': [venueId: string]
  'remove-city': [city: string]
}>()

// Venue search state
const venueSearchQuery = ref('')
const showVenueDropdown = ref(false)
const venueSearchInput = ref<HTMLInputElement | null>(null)

// Search results
const venueSearchResults = computed(() => {
  if (!venueSearchQuery.value.trim() || !props.allVenues) return []

  const query = venueSearchQuery.value.toLowerCase()
  return props.allVenues
    .filter(v => v.name.toLowerCase().includes(query))
    .slice(0, 10)
})

const townSearchResults = computed(() =>
  props.searchTowns ? searchPlaces(venueSearchQuery.value, props.allVenues ?? []).towns : []
)

const hasSearchResults = computed(() => venueSearchResults.value.length > 0 || townSearchResults.value.length > 0)

// The results as one list, in the order shown, for the arrow keys
const searchOptions = computed(() => [
  ...townSearchResults.value.map(town => ({ kind: 'town' as const, id: town })),
  ...venueSearchResults.value.map(venue => ({ kind: 'venue' as const, id: venue.id })),
])
const highlighted = ref(-1)
const searchListId = useId()
const optionId = (index: number) => `${searchListId}-option-${index}`
const searchOpen = computed(() => showVenueDropdown.value && hasSearchResults.value)

watch(searchOptions, () => {
  highlighted.value = -1
})

function onSearchArrow(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  if (!searchOptions.value.length) return
  event.preventDefault()
  showVenueDropdown.value = true
  highlighted.value = movedHighlight(highlighted.value, searchOptions.value.length, event.key)
  nextTick(() => document.getElementById(optionId(highlighted.value))?.scrollIntoView({ block: 'nearest' }))
}

function chooseHighlighted(event: KeyboardEvent) {
  const option = searchOpen.value ? searchOptions.value[highlighted.value] : undefined
  if (!option) return
  event.preventDefault()
  if (option.kind === 'town') selectTownFromSearch(option.id)
  else selectVenueFromSearch(option.id)
}

function selectTownFromSearch(city: string) {
  emit('select-city', city)
  venueSearchQuery.value = ''
  showVenueDropdown.value = false
}

// Closes the list and leaves the person in the search box
function closeSearchOnEscape(event: KeyboardEvent) {
  if (!showVenueDropdown.value) return
  // Only the list closes, not a panel the search sits in
  if (searchOpen.value) event.stopPropagation()
  showVenueDropdown.value = false
  highlighted.value = -1
}

// One area in the tree is drawn as towns alone unless the area level is asked for
const groupByArea = computed(() =>
  props.venuesByRegion.length > 1 || (props.showAreas === true && props.venuesByRegion.length === 1)
)

function regionLabel(region: string, regionName: string): string {
  return (regionName || region).replace(/^the /i, '')
}

function onVenueSearchFocus() {
  showVenueDropdown.value = true
}

function onVenueSearchBlur() {
  // Delay to allow click events on dropdown items
  setTimeout(() => {
    showVenueDropdown.value = false
  }, 200)
}

function selectVenueFromSearch(venueId: string) {
  emit('select-venue', venueId)
  venueSearchQuery.value = ''
  showVenueDropdown.value = false
}

const shownTownChips = computed(() => props.townChips ? props.selectedCities : [])

function removeVenue(venueId: string) {
  emit('remove-venue', venueId)
}

function getVenueCount(venueId: string): number {
  return props.facets?.venueCounts?.[venueId] || 0
}

function toggleRegionExpand(region: string) {
  emit('toggle-region', region)
}

function toggleRegionCheck(region: string) {
  emit('toggle-region-selection', region)
}

function toggleCityExpand(city: string) {
  emit('toggle-city', city)
}

function toggleCityCheck(city: string) {
  emit('toggle-city-selection', city)
}

function toggleVenueCheck(venueId: string) {
  emit('toggle-venue', venueId)
}

function isVenueSelected(venueId: string): boolean {
  return props.selectedVenueIds.includes(venueId)
}
</script>

<template>
  <div class="location-filter">
    <!-- Venue search autocomplete -->
    <div
      v-if="showSearch && allVenues?.length"
      class="venue-search-wrapper"
    >
      <div class="venue-search-input-container">
        <UIcon
          name="i-heroicons-magnifying-glass"
          class="venue-search-icon"
        />
        <input
          ref="venueSearchInput"
          v-model="venueSearchQuery"
          type="text"
          :placeholder="searchTowns ? 'Find a town or venue' : 'Search venues...'"
          :aria-label="searchTowns ? 'Find a town or venue' : 'Search venues'"
          class="venue-search-input"
          role="combobox"
          aria-autocomplete="list"
          autocomplete="off"
          :aria-expanded="searchOpen"
          :aria-controls="searchListId"
          :aria-activedescendant="searchOpen && highlighted >= 0 ? optionId(highlighted) : undefined"
          @focus="onVenueSearchFocus"
          @blur="onVenueSearchBlur"
          @input="showVenueDropdown = true"
          @keydown.down="onSearchArrow"
          @keydown.up="onSearchArrow"
          @keydown.enter="chooseHighlighted"
          @keydown.esc="closeSearchOnEscape"
        >
      </div>
      <!-- Autocomplete dropdown -->
      <!-- The results are reached with the arrow keys from the search box, so
           they are not tab stops and the list never takes the focus -->
      <div
        v-if="searchOpen"
        :id="searchListId"
        class="venue-dropdown"
        role="listbox"
        :aria-label="searchTowns ? 'Towns and venues' : 'Venues'"
      >
        <button
          v-for="(town, index) in townSearchResults"
          :id="optionId(index)"
          :key="`town-${town}`"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="highlighted === index"
          class="venue-dropdown-item"
          :class="{ highlighted: highlighted === index }"
          @mousedown.prevent="selectTownFromSearch(town)"
          @click="selectTownFromSearch(town)"
        >
          <span class="venue-dropdown-name">{{ town }}</span>
          <span class="option-count">Town</span>
        </button>
        <button
          v-for="(venue, index) in venueSearchResults"
          :id="optionId(townSearchResults.length + index)"
          :key="venue.id"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="highlighted === townSearchResults.length + index"
          class="venue-dropdown-item"
          :class="{ highlighted: highlighted === townSearchResults.length + index }"
          @mousedown.prevent="selectVenueFromSearch(venue.id)"
          @click="selectVenueFromSearch(venue.id)"
        >
          <span class="venue-dropdown-name">{{ venue.name }}</span>
          <span
            v-if="getVenueCount(venue.id)"
            class="option-count"
          >
            {{ getVenueCount(venue.id) }}
          </span>
        </button>
      </div>
      <div
        v-else-if="showVenueDropdown && venueSearchQuery.trim() && !hasSearchResults"
        class="venue-dropdown"
      >
        <div class="venue-dropdown-empty">
          {{ searchTowns ? 'No towns or venues found' : 'No venues found' }}
        </div>
      </div>
    </div>

    <!-- Chosen towns (where asked for) and venues, each removable -->
    <div
      v-if="shownTownChips.length > 0 || (selectedVenueObjects && selectedVenueObjects.length > 0)"
      class="venue-chips"
    >
      <TransitionGroup
        name="filter-list"
        tag="div"
        class="venue-chips-list"
      >
        <span
          v-for="town in shownTownChips"
          :key="`town-${town}`"
          class="venue-chip"
          :class="{ inactive: placesInactive }"
        >
          {{ town }}
          <button
            type="button"
            class="venue-chip-remove"
            :disabled="placesInactive"
            :aria-label="`Remove ${town}`"
            @click="emit('remove-city', town)"
          >
            <UIcon
              name="i-heroicons-x-mark"
              class="w-3 h-3"
            />
          </button>
        </span>
        <span
          v-for="venue in selectedVenueObjects"
          :key="venue.id"
          class="venue-chip"
        >
          {{ venue.name }}
          <button
            type="button"
            class="venue-chip-remove"
            :aria-label="`Remove ${venue.name}`"
            @click="removeVenue(venue.id)"
          >
            <UIcon
              name="i-heroicons-x-mark"
              class="w-3 h-3"
            />
          </button>
        </span>
      </TransitionGroup>
    </div>

    <slot name="before-tree" />

    <!-- Location hierarchy -->
    <div class="location-hierarchy">
      <!-- Multiple regions: show region grouping -->
      <template v-if="groupByArea">
        <div
          v-for="{ region, regionName, cities, totalEvents, oneTown } in venuesByRegion"
          :key="region"
          class="region-group"
        >
          <!-- Region header -->
          <div class="region-header-row">
            <button
              type="button"
              class="region-header"
              :aria-expanded="expandedRegions.has(region)"
              @click="toggleRegionExpand(region)"
            >
              <UIcon
                :name="expandedRegions.has(region) ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-right'"
                class="w-4 h-4 text-mute"
              />
              <span class="region-name">{{ regionLabel(region, regionName) }}</span>
              <span class="option-count">{{ totalEvents }}</span>
            </button>
            <button
              type="button"
              class="region-checkbox-btn"
              role="checkbox"
              :disabled="placesInactive"
              :aria-checked="tickState(isRegionFullySelected(region), isRegionPartiallySelected(region))"
              :aria-label="`All of ${regionLabel(region, regionName)}`"
              :class="{
                'active': isRegionFullySelected(region),
                'partial': isRegionPartiallySelected(region)
              }"
              @click.stop="toggleRegionCheck(region)"
            >
              <span
                class="checkbox"
                :class="{
                  'checked': isRegionFullySelected(region),
                  'partial': isRegionPartiallySelected(region)
                }"
              />
            </button>
          </div>

          <!-- Cities under this region -->
          <div
            v-if="expandedRegions.has(region)"
            class="region-cities"
          >
            <div
              v-for="{ city, venues: cityVenues, totalEvents: cityTotal } in cities"
              :key="city"
              class="city-group"
            >
              <!-- City header, left out where the area is one town -->
              <div
                v-if="!oneTown || !showVenues"
                class="city-header-row"
              >
                <button
                  type="button"
                  class="city-header"
                  :aria-expanded="showVenues ? expandedCities.has(city) : undefined"
                  @click="showVenues ? toggleCityExpand(city) : toggleCityCheck(city)"
                >
                  <UIcon
                    v-if="showVenues"
                    :name="expandedCities.has(city) ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-right'"
                    class="w-3.5 h-3.5 text-mute"
                  />
                  <span class="city-name">{{ city }}</span>
                  <span class="option-count">{{ cityTotal }}</span>
                </button>
                <button
                  type="button"
                  class="city-checkbox-btn"
                  role="checkbox"
                  :disabled="placesInactive"
                  :aria-checked="tickState(isCityFullySelected(city), isCityPartiallySelected(city))"
                  :aria-label="`All of ${city}`"
                  :class="{
                    'active': isCityFullySelected(city),
                    'partial': isCityPartiallySelected(city)
                  }"
                  @click.stop="toggleCityCheck(city)"
                >
                  <span
                    class="checkbox"
                    :class="{
                      'checked': isCityFullySelected(city),
                      'partial': isCityPartiallySelected(city)
                    }"
                  />
                </button>
              </div>

              <!-- Venues under this city -->
              <TransitionGroup
                v-if="showVenues && (oneTown || expandedCities.has(city))"
                name="filter-list"
                tag="div"
                class="venue-list"
                :class="{ 'under-area': oneTown }"
              >
                <div
                  v-for="venue in cityVenues"
                  :key="venue.id"
                  class="venue-row"
                >
                  <button
                    type="button"
                    class="checkbox-option venue-option"
                    role="checkbox"
                    :aria-checked="isVenueSelected(venue.id)"
                    :class="{ active: isVenueSelected(venue.id) }"
                    @click="toggleVenueCheck(venue.id)"
                  >
                    <span
                      class="checkbox"
                      :class="{ checked: isVenueSelected(venue.id) }"
                    />
                    <span class="option-label">{{ venue.name }}</span>
                    <span
                      v-if="getVenueCount(venue.id)"
                      class="option-count"
                    >
                      {{ getVenueCount(venue.id) }}
                    </span>
                  </button>
                  <NuxtLink
                    v-if="venueLinks && venue.slug"
                    :to="`/venues/${venue.slug}`"
                    class="venue-page-link"
                    :aria-label="`${venue.name} venue page`"
                    :title="`${venue.name} venue page`"
                  >
                    <UIcon
                      name="i-heroicons-arrow-right"
                      class="w-3.5 h-3.5"
                      aria-hidden="true"
                    />
                  </NuxtLink>
                </div>
              </TransitionGroup>
            </div>
          </div>
        </div>
      </template>

      <!-- Single region: show cities directly without region grouping -->
      <template v-else>
        <div
          v-for="{ city, venues: cityVenues, totalEvents } in venuesByCity"
          :key="city"
          class="city-group"
        >
          <!-- City header -->
          <div class="city-header-row">
            <button
              type="button"
              class="city-header"
              :aria-expanded="showVenues ? expandedCities.has(city) : undefined"
              @click="showVenues ? toggleCityExpand(city) : toggleCityCheck(city)"
            >
              <UIcon
                v-if="showVenues"
                :name="expandedCities.has(city) ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-right'"
                class="w-3.5 h-3.5 text-mute"
              />
              <span class="city-name">{{ city }}</span>
              <span class="option-count">{{ totalEvents }}</span>
            </button>
            <button
              type="button"
              class="city-checkbox-btn"
              role="checkbox"
              :disabled="placesInactive"
              :aria-checked="tickState(isCityFullySelected(city), isCityPartiallySelected(city))"
              :aria-label="`All of ${city}`"
              :class="{
                'active': isCityFullySelected(city),
                'partial': isCityPartiallySelected(city)
              }"
              @click.stop="toggleCityCheck(city)"
            >
              <span
                class="checkbox"
                :class="{
                  'checked': isCityFullySelected(city),
                  'partial': isCityPartiallySelected(city)
                }"
              />
            </button>
          </div>

          <!-- Venues under this city -->
          <TransitionGroup
            v-if="showVenues && expandedCities.has(city)"
            name="filter-list"
            tag="div"
            class="venue-list"
          >
            <div
              v-for="venue in cityVenues"
              :key="venue.id"
              class="venue-row"
            >
              <button
                type="button"
                class="checkbox-option venue-option"
                role="checkbox"
                :aria-checked="isVenueSelected(venue.id)"
                :class="{ active: isVenueSelected(venue.id) }"
                @click="toggleVenueCheck(venue.id)"
              >
                <span
                  class="checkbox"
                  :class="{ checked: isVenueSelected(venue.id) }"
                />
                <span class="option-label">{{ venue.name }}</span>
                <span
                  v-if="getVenueCount(venue.id)"
                  class="option-count"
                >
                  {{ getVenueCount(venue.id) }}
                </span>
              </button>
              <NuxtLink
                v-if="venueLinks && venue.slug"
                :to="`/venues/${venue.slug}`"
                class="venue-page-link"
                :aria-label="`${venue.name} venue page`"
                :title="`${venue.name} venue page`"
              >
                <UIcon
                  name="i-heroicons-arrow-right"
                  class="w-3.5 h-3.5"
                  aria-hidden="true"
                />
              </NuxtLink>
            </div>
          </TransitionGroup>
        </div>
      </template>
    </div>

    <slot name="after-tree" />
  </div>
</template>

<style scoped>
.location-filter {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.location-hierarchy {
  max-height: 300px;
  overflow-y: auto;
}

/* Venue Search */
.venue-search-wrapper {
  position: relative;
  margin-bottom: 0.5rem;
}

.venue-search-input-container {
  position: relative;
  display: flex;
  align-items: center;
}

.venue-search-icon {
  position: absolute;
  left: 0.625rem;
  width: 0.875rem;
  height: 0.875rem;
  color: var(--look-mute);
  pointer-events: none;
}

.venue-search-input {
  width: 100%;
  padding: 0.5rem 0.75rem 0.5rem 2rem;
  font-size: 0.9375rem;
  color: var(--look-ink);
  background: var(--look-paper);
  border: 1px solid var(--look-line);
  border-radius: 0.375rem;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.venue-search-input:focus {
  border-color: var(--look-ink);
}

.venue-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 0.25rem;
  background: var(--look-paper);
  border: 1px solid var(--look-line);
  border-radius: 0.375rem;
  box-shadow: 0 4px 12px color-mix(in srgb, var(--look-ink) 14%, transparent);
  z-index: 50;
  max-height: 200px;
  overflow-y: auto;
}

.venue-dropdown-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0.75rem;
  font-size: 0.9375rem;
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
  transition: background-color 0.15s;
}

.venue-dropdown-item:hover,
.venue-dropdown-item.highlighted {
  background-color: var(--look-soft);
}

.venue-dropdown-item.highlighted {
  outline: 2px solid var(--look-focus);
  outline-offset: -2px;
}

.venue-dropdown-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.venue-dropdown-empty {
  padding: 0.75rem;
  text-align: center;
  font-size: 0.8125rem;
  color: var(--look-mute);
}

/* Venue Chips */
.venue-chips {
  margin-bottom: 0.5rem;
}

.venue-chips-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.venue-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.5rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--look-ink);
  background-color: var(--look-soft);
  border-radius: 9999px;
}

.venue-chip-remove {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.125rem;
  margin-left: 0.125rem;
  border-radius: 9999px;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--look-mute);
  transition: color 0.15s, background-color 0.15s;
}

.venue-chip-remove:hover {
  color: var(--look-ink);
  background-color: var(--look-line);
}

/* Not applying just now: grey, still readable */
.venue-chip.inactive {
  color: var(--look-mute);
  background-color: var(--look-soft);
}

.venue-chip.inactive .venue-chip-remove {
  color: var(--look-mute);
  cursor: default;
}

.region-checkbox-btn:disabled,
.city-checkbox-btn:disabled {
  cursor: default;
}

.region-checkbox-btn:disabled .checkbox,
.city-checkbox-btn:disabled .checkbox {
  border-color: var(--look-line);
}

.region-checkbox-btn:disabled .checkbox.checked,
.region-checkbox-btn:disabled .checkbox.partial,
.city-checkbox-btn:disabled .checkbox.checked,
.city-checkbox-btn:disabled .checkbox.partial {
  border-color: var(--look-mute);
  background-color: var(--look-mute);
}

/* Region styles */
.region-group {
  border-bottom: 1px solid var(--look-line);
  padding-bottom: 0.25rem;
}

.region-group:last-child {
  border-bottom: none;
}

.region-header-row {
  display: flex;
  align-items: center;
  border-radius: 0.25rem;
  transition: background 0.15s;
}

.region-header-row:hover {
  background: var(--look-soft);
}

.region-header {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.5rem;
  font-weight: 600;
  color: var(--look-ink);
  text-align: left;
  justify-content: flex-start;
  background: none;
  border: none;
  cursor: pointer;
}

.region-name {
  flex: 1;
  text-transform: capitalize;
}

.region-checkbox-btn,
.city-checkbox-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.375rem 0.5rem;
  background: none;
  border: none;
  cursor: pointer;
}

.region-cities {
  padding-left: 0.75rem;
  padding-top: 0.25rem;
}

/* City styles */
.city-group {
  margin-bottom: 0.125rem;
}

.city-header-row {
  display: flex;
  align-items: center;
  transition: background 0.15s;
  border-radius: 0.25rem;
}

.city-header-row:hover {
  background: var(--look-soft);
}

.city-header {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.5rem;
  color: var(--look-ink);
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
}

.city-name {
  flex: 1;
}

/* Venue list */
.venue-list {
  padding-left: 1.25rem;
  padding-top: 0.25rem;
}

.venue-list.under-area {
  padding-left: 0.5rem;
  padding-top: 0;
}

.checkbox-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  color: var(--look-ink);
  border-radius: 0.25rem;
  transition: background-color 0.15s;
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
}

.checkbox-option:hover {
  background-color: var(--look-soft);
}

.checkbox-option.active {
  font-weight: 600;
}

.venue-row {
  display: flex;
  align-items: stretch;
}

.venue-row .venue-option {
  flex: 1;
  min-width: 0;
}

.venue-page-link {
  display: flex;
  align-items: center;
  padding: 0 0.5rem;
  color: var(--look-mute);
  border-radius: 0.25rem;
}

.venue-page-link:hover {
  color: var(--look-ink);
  background: var(--look-soft);
}

.venue-search-input:focus-visible,
.region-header:focus-visible,
.region-checkbox-btn:focus-visible,
.city-header:focus-visible,
.city-checkbox-btn:focus-visible,
.checkbox-option:focus-visible,
.venue-page-link:focus-visible,
.venue-dropdown-item:focus-visible,
.venue-chip-remove:focus-visible {
  outline: 3px solid var(--look-focus);
  outline-offset: -3px;
}

.venue-option {
  font-size: 0.9375rem;
}

/* Checkbox styles */
.checkbox {
  width: 1rem;
  height: 1rem;
  border-radius: 0.1875rem;
  border: 1.5px solid var(--look-mute);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.checkbox.checked {
  border-color: var(--look-ink);
  background-color: var(--look-ink);
}

.checkbox.checked::after {
  content: '';
  width: 0.375rem;
  height: 0.25rem;
  border-left: 2px solid var(--look-on-ink);
  border-bottom: 2px solid var(--look-on-ink);
  transform: rotate(-45deg);
  margin-top: -1px;
}

.checkbox.partial {
  background-color: var(--look-ink);
  border-color: var(--look-ink);
}

.checkbox.partial::after {
  content: '';
  width: 0.5rem;
  height: 2px;
  background: var(--look-on-ink);
  border-radius: 1px;
}

.option-label {
  flex: 1;
  text-align: left;
}

/* Both meet 4.5:1 on their row, hovered or not */
.option-count {
  font-size: 0.875rem;
  color: var(--look-mute);
  margin-left: auto;
}

.checkbox-option.active .option-count {
  color: var(--look-mute);
}

/* Transitions */
.filter-list-enter-active,
.filter-list-leave-active {
  transition: all 0.2s ease;
}

.filter-list-enter-from,
.filter-list-leave-to {
  opacity: 0;
  transform: translateX(-10px);
}
</style>
