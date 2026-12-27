<script setup lang="ts">
import { addressLine, phoneHref, websiteName } from '~/lib/venuePage'

// A venue's practical details: the map, address and contact links, getting
// in, and the links to claim the venue and to report a problem. The venue
// page places it beside its picture on wide screens and after the events on
// phones.
const props = defineProps<{
  venue: {
    name: string
    address?: string | null
    city?: string | null
    state?: string | null
    phone?: string | null
    website?: string | null
    email?: string | null
    latitude?: number | null
    longitude?: number | null
    accessibilityInfo?: string | null
  }
  canClaim: boolean
  /** What adding the venue does by email: shown until it is in my venues */
  showNote?: boolean
  adding?: boolean
  areaId?: string | null
}>()

const emit = defineEmits<{ claim: [], report: [], add: [] }>()

const address = computed(() => addressLine(props.venue))
const hasMap = computed(() => props.venue.latitude != null && props.venue.longitude != null)
</script>

<template>
  <div class="space-y-5">
    <div
      v-if="hasMap"
      class="h-56 overflow-hidden rounded-lg bg-soft"
    >
      <VenueMap
        :key="`venue-${venue.latitude}-${venue.longitude}`"
        :venues="[{
          id: 'single-venue',
          name: venue.name,
          slug: '',
          latitude: venue.latitude!,
          longitude: venue.longitude!,
          city: venue.city,
          address: venue.address
        }]"
        :force-center="true"
        class="h-full w-full"
      />
    </div>

    <div
      v-if="address || venue.phone || venue.website || venue.email"
      class="space-y-1 text-ink"
    >
      <p v-if="address">
        {{ address }}
      </p>
      <p v-if="venue.phone">
        <a
          :href="phoneHref(venue.phone)"
          class="look-link font-normal"
        >{{ venue.phone }}</a>
      </p>
      <p v-if="venue.website">
        <a
          :href="venue.website"
          target="_blank"
          rel="noopener noreferrer"
          class="look-link font-normal"
        >{{ websiteName(venue.website) }}</a>
      </p>
      <p v-if="venue.email">
        <a
          :href="`mailto:${venue.email}`"
          class="look-link font-normal break-all"
        >{{ venue.email }}</a>
      </p>
    </div>

    <div v-if="venue.accessibilityInfo">
      <h2 class="font-semibold text-ink">
        Getting in
      </h2>
      <p class="mt-1 text-ink whitespace-pre-line">
        {{ venue.accessibilityInfo }}
      </p>
    </div>


    <FollowEmailNote
      v-if="showNote"
      kind="venue"
      follow-label="Add to my venues"
      :venue-area-id="areaId"
      :loading="adding"
      @follow="emit('add')"
    />

    <p
      v-if="canClaim"
      class="text-sm text-mute"
    >
      Run this venue? <button
        type="button"
        class="look-link"
        @click="emit('claim')"
      >
        Claim it
      </button>
    </p>

    <p class="text-sm text-mute">
      Something wrong here? <button
        type="button"
        class="look-link"
        @click="emit('report')"
      >
        Report a problem
      </button>
    </p>
  </div>
</template>
