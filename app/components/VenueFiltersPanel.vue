<script setup lang="ts">
import FilterSection from '~/components/filters/FilterSection.vue'
import { filterVenues, townsByArea, VENUE_KINDS, type VenueFilters, type VenueListing, type VenueSection } from '~/lib/venuesPage'

// The venues page's filters: Where (towns, under their areas), Kind of place and Show,
// all as the same ticked rows with counts. Every section stays open. Its state is the
// page's, so ticking a town here leaves the home page alone.
const props = defineProps<{
  // Every venue, before any filter
  venues: VenueListing[]
  // The visitor's area, whose towns come first
  homeSlug: string | null
  // The visitor's own venues, for "Only my venues"
  favoriteIds: ReadonlySet<string>
}>()

const filters = defineModel<VenueFilters>({ required: true })

const { loggedIn } = useUserSession()
const { requestSignIn } = useSignInAction()

// Each number is what ticking that choice would show, given the other filters
const shownWith = (change: Partial<VenueFilters>) =>
  filterVenues(props.venues, { ...filters.value, ...change }, { query: '', favoriteIds: props.favoriteIds })

// Each town once, with how many venues ticking it shows. A ticked town stays
// listed when nothing in it is left.
const areaTowns = computed(() => townsByArea(shownWith({ towns: [] }), props.venues, filters.value.towns, props.homeSlug))
const townTicked = (town: string) => filters.value.towns.includes(town)

function toggleTown(town: string) {
  const ticked = townTicked(town)
  filters.value = { ...filters.value, towns: ticked ? filters.value.towns.filter(t => t !== town) : [...filters.value.towns, town] }
}

function toggleKind(kind: string) {
  const on = filters.value.kinds.includes(kind)
  filters.value = { ...filters.value, kinds: on ? filters.value.kinds.filter(k => k !== kind) : [...filters.value.kinds, kind] }
}

// The kinds on offer, with how many venues ticking each shows
const kinds = computed(() => {
  const base = shownWith({ kinds: [] })
  return VENUE_KINDS
    .map(k => ({ ...k, count: base.filter(v => v.venueType === k.value).length }))
    .filter(k => k.count > 0 || filters.value.kinds.includes(k.value))
})

const withEvents = computed(() => shownWith({ upcomingOnly: true }).length)

// Signed out, "Only my venues" asks them to sign in first
function onMine(event: Event) {
  if (loggedIn.value) {
    filters.value = { ...filters.value, mineOnly: (event.target as HTMLInputElement).checked }
    return
  }
  ;(event.target as HTMLInputElement).checked = false
  requestSignIn({ kind: 'my-venues', id: '', name: '' })
}

const root = ref<HTMLElement | null>(null)
/** Bring a section into view, for a part of the sentence that opens it. */
function showSection(section: VenueSection) {
  root.value?.querySelector<HTMLElement>(`[data-venue-section="${section}"]`)?.scrollIntoView({ block: 'start' })
}
defineExpose({ showSection })
</script>

<template>
  <div
    ref="root"
    class="venue-filters"
  >
    <div data-venue-section="where">
      <FilterSection
        title="Where"
        section-key="where"
        bare="titled"
        :is-expanded="true"
      >
        <div
          v-for="group in areaTowns"
          :key="group.area"
          class="venue-filters-area"
        >
          <h4
            v-if="areaTowns.length > 1 && !group.oneTown"
            class="venue-filters-area-name"
          >
            {{ group.area }}
          </h4>
          <ul class="venue-filters-list">
            <li
              v-for="town in group.towns"
              :key="town.name"
            >
              <label>
                <input
                  type="checkbox"
                  :checked="townTicked(town.name)"
                  @change="toggleTown(town.name)"
                >
                <span>{{ group.oneTown ? group.area : town.name }}</span>
                <span class="venue-filters-count">{{ town.count }}</span>
              </label>
            </li>
          </ul>
        </div>
      </FilterSection>
    </div>

    <div data-venue-section="kind">
      <FilterSection
        title="Kind of place"
        section-key="kind"
        bare="titled"
        :is-expanded="true"
      >
        <ul class="venue-filters-list">
          <li
            v-for="kind in kinds"
            :key="kind.value"
          >
            <label>
              <input
                type="checkbox"
                :checked="filters.kinds.includes(kind.value)"
                @change="toggleKind(kind.value)"
              >
              <span>{{ kind.label }}</span>
              <span class="venue-filters-count">{{ kind.count }}</span>
            </label>
          </li>
        </ul>
      </FilterSection>
    </div>

    <div data-venue-section="show">
      <FilterSection
        title="Show"
        section-key="show"
        bare="titled"
        :is-expanded="true"
      >
        <ul class="venue-filters-list">
          <li>
            <label>
              <input
                type="checkbox"
                :checked="filters.upcomingOnly"
                @change="filters = { ...filters, upcomingOnly: ($event.target as HTMLInputElement).checked }"
              >
              <span>Only with events coming up</span>
              <span class="venue-filters-count">{{ withEvents }}</span>
            </label>
          </li>
          <li>
            <label>
              <input
                type="checkbox"
                :checked="loggedIn && filters.mineOnly"
                @change="onMine"
              >
              <span>Only my venues</span>
            </label>
          </li>
        </ul>
      </FilterSection>
    </div>
  </div>
</template>

<style scoped>
.venue-filters-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.venue-filters-list label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0;
  cursor: pointer;
}

.venue-filters-list input {
  width: 1rem;
  height: 1rem;
  accent-color: var(--look-ink);
}

.venue-filters-area + .venue-filters-area {
  margin-top: 0.75rem;
}

.venue-filters-area-name {
  margin: 0 0 0.25rem;
  color: var(--look-mute);
  font-size: 0.875rem;
  font-weight: 600;
}

.venue-filters-count {
  margin-left: auto;
  color: var(--look-mute);
  font-size: 0.875rem;
}
</style>
