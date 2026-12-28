<script setup lang="ts">
import { nextTick } from 'vue'

const emit = defineEmits<{
  'update:venueId': [value: string | null]
  'update:locationName': [value: string]
  'update:locationAddress': [value: string]
  'update:locationLat': [value: number | null]
  'update:locationLng': [value: number | null]
}>()

const changeButton = ref<HTMLButtonElement | null>(null)
const searchInput = ref<{ inputRef?: HTMLInputElement | null } | null>(null)

const searchQuery = ref('')
const venues = ref<Array<{ id: string; name: string; slug: string; city: string | null }>>([])
const selectedVenue = ref<{ id: string; name: string } | null>(null)
const showCustomLocation = ref(false)
const searching = ref(false)
const locationName = ref('')
const locationAddress = ref('')

let searchTimeout: ReturnType<typeof setTimeout> | null = null

async function searchVenues() {
  if (searchQuery.value.length < 2) {
    venues.value = []
    return
  }

  searching.value = true
  try {
    const results = await $fetch('/api/venues/search', {
      query: { q: searchQuery.value, limit: 10 },
    })
    venues.value = (results as any).venues || results || []
  } catch {
    venues.value = []
  } finally {
    searching.value = false
  }
}

function onSearchInput() {
  if (searchTimeout) clearTimeout(searchTimeout)
  searchTimeout = setTimeout(searchVenues, 300)
}

function selectVenue(venue: { id: string; name: string }) {
  selectedVenue.value = venue
  searchQuery.value = venue.name
  venues.value = []
  showCustomLocation.value = false
  emit('update:venueId', venue.id)
  emit('update:locationName', '')
  emit('update:locationAddress', '')
  emit('update:locationLat', null)
  emit('update:locationLng', null)
  // The button just pressed is gone, so keyboard focus moves to what replaced it
  nextTick(() => changeButton.value?.focus())
}

function clearVenue() {
  selectedVenue.value = null
  searchQuery.value = ''
  emit('update:venueId', null)
}

function changeVenue() {
  clearVenue()
  nextTick(() => searchInput.value?.inputRef?.focus())
}

function toggleCustomLocation() {
  showCustomLocation.value = true
  selectedVenue.value = null
  searchQuery.value = ''
  venues.value = []
  emit('update:venueId', null)
}

function searchInstead() {
  showCustomLocation.value = false
  // A place typed and then hidden must not go in with the event
  locationName.value = ''
  locationAddress.value = ''
  emit('update:locationName', '')
  emit('update:locationAddress', '')
  clearVenue()
}
</script>

<template>
  <div>
    <div v-if="!showCustomLocation">
      <div class="relative">
        <UFormField
          label="Venue"
          required
        >
          <!-- Enter here must not send the form this sits in -->
          <UInput
            v-if="!selectedVenue"
            ref="searchInput"
            v-model="searchQuery"
            placeholder="Search for a venue"
            icon="i-heroicons-magnifying-glass"
            autocomplete="off"
            @input="onSearchInput"
            @keydown.enter.prevent
          />
          <div
            v-else
            class="flex items-center justify-between gap-3 rounded-lg bg-soft px-3 py-2"
          >
            <span class="font-semibold">{{ selectedVenue.name }}</span>
            <button
              ref="changeButton"
              type="button"
              class="look-link look-on-soft text-sm"
              @click="changeVenue"
            >
              Change
            </button>
          </div>
        </UFormField>

        <ul
          v-if="venues.length > 0 && !selectedVenue"
          class="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-line bg-paper py-1 shadow-lg"
          aria-label="Venues found"
        >
          <li
            v-for="venue in venues"
            :key="venue.id"
          >
            <button
              type="button"
              class="w-full px-3 py-2 text-left hover:bg-marker hover:text-on-marker"
              @click="selectVenue(venue)"
            >
              <span class="font-semibold">{{ venue.name }}</span>{{ venue.city ? `, ${venue.city}` : '' }}
            </button>
          </li>
        </ul>
      </div>
      <p
        role="status"
        class="mt-1 text-sm text-mute"
      >
        {{ searching ? 'Searching' : '' }}
      </p>
      <button
        type="button"
        class="look-link text-sm"
        @click="toggleCustomLocation"
      >
        It's somewhere else
      </button>
    </div>

    <div
      v-else
      class="space-y-5"
    >
      <UFormField
        label="Name of the place"
        required
      >
        <UInput
          v-model="locationName"
          placeholder="Community center, town hall"
          @update:model-value="emit('update:locationName', locationName)"
        />
      </UFormField>
      <UFormField label="Address">
        <UInput
          v-model="locationAddress"
          @update:model-value="emit('update:locationAddress', locationAddress)"
        />
      </UFormField>
      <button
        type="button"
        class="look-link text-sm"
        @click="searchInstead"
      >
        Search for a venue instead
      </button>
    </div>
  </div>
</template>
