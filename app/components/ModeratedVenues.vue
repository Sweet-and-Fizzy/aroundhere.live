<script setup lang="ts">
// Only for people who moderate a venue; nothing at all for anyone else
const { data } = useLazyFetch('/api/user/moderated-venues', { server: false })

const venues = computed(() => data.value?.items ?? [])
</script>

<template>
  <section v-if="venues.length > 0">
    <h2 class="mb-3 text-lg font-semibold">
      Venues you moderate
    </h2>
    <ul class="divide-y divide-line border-y border-line">
      <li
        v-for="item in venues"
        :key="item.id"
        class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3"
      >
        <NuxtLink
          :to="`/venues/${item.venue.slug}`"
          class="look-link"
        >{{ item.venue.name }}</NuxtLink>
        <div class="flex items-baseline gap-4 text-sm">
          <span v-if="item.pendingCount > 0">{{ item.pendingCount }} waiting for review</span>
          <NuxtLink
            :to="`/venues/${item.venue.slug}/moderate`"
            class="look-link"
            :aria-label="`Moderate ${item.venue.name}`"
          >Moderate</NuxtLink>
        </div>
      </li>
    </ul>
  </section>
</template>
