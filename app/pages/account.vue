<script setup lang="ts">
// The account area: its list of pages beside the open one. The guard here
// covers every page beneath it. Drawn in the browser only (routeRules in
// nuxt.config.ts): who is signed in is known there, and a page drawn on the
// server would leave its layout behind on the sign-in page it leads to.
import { provideAccountPreferences } from '~/composables/useAccountPreferences'

definePageMeta({ middleware: ['auth'] })

useSeoMeta({ robots: 'noindex' })

// Asked for again as each page opens, so a setting changed elsewhere shows
const { refresh } = provideAccountPreferences()
const route = useRoute()
watch(() => route.path, () => refresh(), { immediate: true })
</script>

<template>
  <div class="mx-auto max-w-6xl py-4 text-ink sm:py-8 lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-12">
    <AccountNav class="mb-6 lg:mb-0 lg:pt-2" />
    <div class="min-w-0">
      <ConfirmAddressNotice />
      <NuxtPage />
    </div>
  </div>
</template>
