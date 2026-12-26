<script setup lang="ts">
import { eventsComingText, kindLabel, nextEventText, upcomingCount, type VenueListing } from '~/lib/venuesPage'

// One venue on the venues page. Pressing the row (or its name, for keyboard and
// screen-reader users) selects it on the map; its link and the heart are reached
// separately. The name is not a link: "Venue page" is the way through, and the
// venue page lists its events.)
const props = defineProps<{
  venue: VenueListing
  selected: boolean
}>()

const emit = defineEmits<{
  select: []
  point: [on: boolean]
}>()

const count = computed(() => upcomingCount(props.venue))
const next = computed(() => props.venue.events?.[0])
const where = computed(() => [props.venue.city, kindLabel(props.venue.venueType).toLowerCase()].filter(Boolean).join(', '))

// A press on a link or the heart is theirs, not the row's
function onRowClick(event: Event) {
  if ((event.target as HTMLElement).closest('a, button')) return
  emit('select')
}
</script>

<template>
  <li
    class="venue-row"
    :class="{ 'is-selected': selected }"
    :data-venue-id="venue.id"
    @click="onRowClick"
    @mouseenter="emit('point', true)"
    @mouseleave="emit('point', false)"
    @focusin="emit('point', true)"
    @focusout="emit('point', false)"
  >
    <h2 class="venue-row-name">
      <button
        type="button"
        :aria-pressed="selected"
        :aria-label="`${venue.name}, show on the map`"
        @click="emit('select')"
      >
        {{ venue.name }}
      </button>
    </h2>
    <p class="venue-row-where">
      {{ where }}
    </p>
    <p
      v-if="next"
      class="venue-row-next"
    >
      {{ nextEventText(next, venue.region?.timezone || 'America/New_York') }}
    </p>
    <p class="venue-row-go">
      <NuxtLink
        :to="`/venues/${venue.slug}`"
        class="look-link"
      >
        Venue page
      </NuxtLink>
      <span
        v-if="count > 0"
        class="venue-row-count"
      >{{ eventsComingText(count) }}</span>
    </p>
    <div class="venue-row-fav">
      <FavoriteButton
        :id="venue.id"
        type="venue"
        :name="venue.name"
        :slug="venue.slug"
        size="sm"
      />
    </div>
  </li>
</template>

<style scoped>
.venue-row {
  position: relative;
  border-bottom: 1px solid var(--look-line);
  padding: 0.875rem 2.75rem 0.875rem 0.625rem;
  margin: 0 -0.625rem;
  cursor: pointer;
}

/* Square at rest, so the line under each row runs straight to its ends. The
   fill is rounded, and its own line is hidden while it shows. */
.venue-row:hover,
.venue-row.is-selected {
  border-radius: 0.5rem;
  border-bottom-color: transparent;
  background: var(--look-soft);
  /* The link's cover over its marker stroke matches the row */
  --behind-text: var(--look-soft);
}

.venue-row.is-selected {
  box-shadow: inset 0 0 0 1.5px var(--look-ink);
}

.venue-row-name {
  margin: 0 0 0.125rem;
  font: 700 1.125rem/1.2 var(--font-display);
}

.venue-row-name button {
  font: inherit;
  color: inherit;
  text-align: left;
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
}

.venue-row-where,
.venue-row-next {
  margin: 0;
  font-size: 0.906rem;
}

.venue-row-where {
  color: var(--look-mute);
}

.venue-row-next {
  margin-top: 0.375rem;
}

.venue-row-go {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1.25rem;
  margin: 0.5rem 0 0;
  font-size: 0.906rem;
}

.venue-row-count {
  color: var(--look-mute);
}

.venue-row-fav {
  position: absolute;
  top: 0.5rem;
  right: 0.375rem;
}
</style>
