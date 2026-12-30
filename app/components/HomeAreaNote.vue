<script setup lang="ts">
import { onlyAreaShown } from '~/lib/area'
import { defaultAreaShown } from '~/lib/sidebar'

// Only while the list shows the visitor's area: a link to another speaks for itself
const { filters, mapNarrows, needsArea } = useEventFilters()
const { current, areaSlug } = useArea()

const shown = computed(() => !!current.value && !mapNarrows.value
  && onlyAreaShown(filters.value, defaultAreaShown(needsArea(), areaSlug.value)) === current.value.slug)
</script>

<template>
  <AreaNote
    list="events"
    :shown="shown"
  />
</template>
