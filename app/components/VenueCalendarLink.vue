<script setup lang="ts">
import { calendarLinks, venueCalendarPath } from '~/lib/calendarLinks'

const props = defineProps<{
  slug: string
}>()

const config = useRuntimeConfig()
const links = computed(() => calendarLinks(config.public.siteUrl, venueCalendarPath(props.slug)))
</script>

<template>
  <UPopover>
    <button
      type="button"
      class="flex items-center gap-1.5 text-sm text-gray-600 hover:text-primary-600 transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 rounded"
    >
      <UIcon
        name="i-heroicons-calendar-days"
        class="w-4 h-4"
        aria-hidden="true"
      />
      Subscribe to calendar
    </button>

    <template #content>
      <div class="p-4 w-80 max-w-[90vw] space-y-3">
        <p class="text-sm text-gray-700">
          New events at this venue appear in your calendar as they are listed.
        </p>
        <CalendarAddress
          :address="links.address"
          :subscribe="links.subscribe"
        />
      </div>
    </template>
  </UPopover>
</template>
