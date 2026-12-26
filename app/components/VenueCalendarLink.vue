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
    <UButton
      color="neutral"
      variant="outline"
      size="lg"
      icon="i-heroicons-calendar-days"
    >
      Subscribe in calendar
    </UButton>

    <template #content>
      <div class="p-4 w-80 max-w-[90vw] space-y-3">
        <p class="text-sm text-ink">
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
