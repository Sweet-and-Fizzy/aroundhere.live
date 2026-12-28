<script setup lang="ts">
useSeoMeta({ title: 'Events you added - AroundHere.live' })
</script>

<template>
  <div class="max-w-3xl">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="font-display text-3xl font-bold leading-tight">
        Events you added
      </h1>
      <UButton to="/events/submit">
        Submit an event
      </UButton>
    </div>
    <MySubmissions class="mt-6" />
    <ModeratedVenues class="mt-10" />
  </div>
</template>
