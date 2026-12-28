<script setup lang="ts">
import { safeLink } from '~~/shared/utils/safeLink'
import { scrapedPreview } from '~/lib/scrapedPreview'

// One event a scraper found, for checking the scraper before it is saved
const props = defineProps<{ event: Record<string, unknown> }>()

const shown = computed(() => scrapedPreview(props.event))

const pictureFailed = ref(false)
watch(() => shown.value.imageUrl, () => { pictureFailed.value = false })
</script>

<template>
  <div class="flex gap-4 border-b border-line py-4">
    <img
      v-if="shown.imageUrl && !pictureFailed"
      :src="shown.imageUrl"
      alt=""
      loading="lazy"
      class="max-h-36 w-28 flex-shrink-0 self-start rounded-lg object-contain"
      @error="pictureFailed = true"
    >
    <p
      v-else
      class="flex h-20 w-28 flex-shrink-0 items-center justify-center rounded-lg bg-soft p-2 text-center text-sm text-mute"
    >
      {{ pictureFailed ? 'Picture did not load' : 'No picture' }}
    </p>
    <div class="min-w-0 flex-1 text-sm">
      <p class="break-words text-base font-semibold">
        {{ shown.title }}
      </p>
      <p>{{ shown.when }}</p>
      <p v-if="shown.details">
        {{ shown.details }}
      </p>
      <p
        v-if="shown.artists"
        class="break-words"
      >
        {{ shown.artists }}
      </p>
      <p
        v-if="shown.genres"
        class="break-words"
      >
        Genres: {{ shown.genres }}
      </p>
      <p
        v-if="shown.description"
        class="mt-1 break-words text-mute"
      >
        {{ shown.description }}
      </p>
      <a
        v-if="safeLink(shown.ticketUrl)"
        :href="safeLink(shown.ticketUrl)"
        target="_blank"
        rel="noopener noreferrer"
        class="look-link mt-1 inline-block"
      >Tickets</a>
    </div>
  </div>
</template>
