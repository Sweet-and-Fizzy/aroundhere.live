<script setup lang="ts">
definePageMeta({
  middleware: 'admin',
})

const { data: response } = await useFetch('/api/admin/events/held')
const events = computed(() => response.value?.events || [])
const total = computed(() => response.value?.total ?? events.value.length)

const REASONS: Record<string, string> = {
  notice: 'Looks like a venue notice',
  unclassified: 'Could not be classified',
}

function formatDate(date: string | Date) {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

useSeoMeta({
  title: 'Admin - Held Events',
  description: 'Listings held for review and hidden from the public',
})
</script>

<template>
  <div class="px-4 py-8 max-w-6xl mx-auto">
    <div class="flex justify-between items-center mb-2">
      <h1 class="text-3xl font-bold">
        Held events
      </h1>
      <span class="text-sm text-mute">
        {{ total }} event{{ total === 1 ? '' : 's' }}
      </span>
    </div>
    <p class="text-sm text-mute mb-6">
      Upcoming listings from venue calendars that are hidden from the public until someone reviews them.
      Open one and press "Show this event" to put it back.
    </p>

    <p
      v-if="total > events.length"
      class="text-sm text-mute mb-4"
    >
      Showing the first {{ events.length }} of {{ total }}, soonest first.
    </p>

    <div
      v-if="events.length === 0"
      class="border border-line rounded-lg p-8 text-center text-mute"
    >
      No held events
    </div>

    <div
      v-else
      class="border border-line rounded-lg overflow-x-auto"
    >
      <table class="min-w-full divide-y divide-line">
        <thead class="bg-soft">
          <tr>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Event
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Venue
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Date
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Why it is held
            </th>
          </tr>
        </thead>
        <tbody class="bg-paper divide-y divide-line">
          <tr
            v-for="event in events"
            :key="event.id"
          >
            <td class="px-6 py-4">
              <NuxtLink
                :to="`/events/${event.slug}`"
                class="look-link"
              >
                {{ event.title }}
              </NuxtLink>
            </td>
            <td class="px-6 py-4 text-sm text-ink">
              {{ event.venue?.name || 'N/A' }}
            </td>
            <td class="px-6 py-4 text-sm text-ink whitespace-nowrap">
              {{ formatDate(event.startsAt) }}
            </td>
            <td class="px-6 py-4 text-sm text-mute">
              {{ REASONS[event.reason] }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
