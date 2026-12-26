<script setup lang="ts">
import { calendarLinks } from '~/lib/calendarLinks'

// Asked for in the browser only, so the address is never part of the page as
// the server sends it
const { data, status } = useFetch<{ path: string }>('/api/user/calendar-feed', { server: false, lazy: true })

const config = useRuntimeConfig()
const links = computed(() => data.value ? calendarLinks(config.public.siteUrl, data.value.path) : null)

const confirming = ref(false)
const replacing = ref(false)
const failed = ref(false)

async function replaceAddress() {
  replacing.value = true
  failed.value = false
  try {
    data.value = await $fetch<{ path: string }>('/api/user/calendar-feed', { method: 'POST' })
    confirming.value = false
  } catch {
    failed.value = true
  } finally {
    replacing.value = false
  }
}
</script>

<template>
  <div class="space-y-3">
    <h2 class="text-lg font-semibold text-ink">
      Calendar
    </h2>
    <p class="text-sm text-ink">
      See events at your favorite venues, by your favorite artists, and ones you marked interested or going in your calendar app.
      Anyone with this address can see the calendar.
    </p>

    <CalendarAddress
      v-if="links"
      :address="links.address"
      :subscribe="links.subscribe"
    />
    <div
      v-else-if="status === 'error'"
      class="text-sm text-mute"
    >
      The calendar address could not be loaded. Try again later.
    </div>
    <div
      v-else
      class="flex justify-center py-4"
    >
      <UIcon
        name="i-heroicons-arrow-path"
        class="w-5 h-5 animate-spin text-mute"
      />
    </div>

    <div
      v-if="links"
      class="pt-3 border-t border-line text-sm"
    >
      <div
        v-if="confirming"
        class="space-y-2"
      >
        <p class="text-ink">
          The current address will stop working, and calendars using it will stop updating.
        </p>
        <div class="flex gap-2">
          <UButton
            color="neutral"
            size="sm"
            :loading="replacing"
            @click="replaceAddress"
          >
            Replace address
          </UButton>
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            :disabled="replacing"
            @click="confirming = false"
          >
            Cancel
          </UButton>
        </div>
        <p
          v-if="failed"
          class="text-danger"
        >
          The address could not be replaced. Try again.
        </p>
      </div>
      <button
        v-else
        type="button"
        class="look-link"
        @click="confirming = true"
      >
        Get a new address
      </button>
    </div>
  </div>
</template>
