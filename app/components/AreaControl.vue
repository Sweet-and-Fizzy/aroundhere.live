<script setup lang="ts">
import { footerArea } from '~/lib/area'

// The footer's quiet way to see and change the home area from any page
const { areas, current } = useArea()

const view = computed(() => footerArea(areas.value, current.value))
</script>

<template>
  <p v-if="view">
    <span class="sr-only">Showing events around </span>{{ view.name }}
    <template v-if="view.canChange">
      <span
        class="mx-2"
        aria-hidden="true"
      >·</span>
      <ChangeArea label="Change area" />
    </template>
  </p>
</template>
