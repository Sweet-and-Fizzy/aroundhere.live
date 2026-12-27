<script setup lang="ts">
import { shallowRef } from 'vue'
import { settingSaver, type SettingSaver } from '~/lib/accountSettings'

useSeoMeta({ title: 'Wednesday email - AroundHere' })

interface EmailSettings {
  enableRecommendations: boolean
  notifyFavoriteArtists: boolean
  regionId: string | undefined
}

const { preferences, failed, refresh, save } = useAccountPreferences()
const { followAccountArea } = useArea()
const { markChosen } = useAccountArea()
const toast = useToast()

const saver = shallowRef<SettingSaver<EmailSettings> | null>(null)
watch(preferences, (p) => {
  if (!p) return
  const now: EmailSettings = {
    enableRecommendations: p.enableRecommendations,
    notifyFavoriteArtists: p.notifyFavoriteArtists,
    regionId: p.regionId ?? undefined,
  }
  if (saver.value) saver.value.accept(now)
  else saver.value = settingSaver(now, save)
}, { immediate: true })

// A save can fail after the person has moved on, where this page can't say so
let open = true
onBeforeUnmount(() => { open = false })

async function change<K extends keyof EmailSettings>(field: K, value: EmailSettings[K], name: string) {
  if (!saver.value) return false
  const ok = await saver.value.set(field, value)
  if (!ok && !open) toast.add({ title: `Your change to ${name} didn't save. Please try again.`, color: 'error' })
  return ok
}

const areas = computed(() => (preferences.value?.availableRegions ?? [])
  .map(r => ({ label: r.name.charAt(0).toUpperCase() + r.name.slice(1), value: r.id }))
  .sort((a, b) => a.label.localeCompare(b.label)))

async function changeArea(regionId: string) {
  const area = preferences.value?.availableRegions.find(r => r.id === regionId)
  if (!await change('regionId', regionId, 'your area')) return
  // The account has an area now, and it is the one this device opens on
  markChosen()
  if (area) followAccountArea(area.slug)
}
</script>

<template>
  <div class="max-w-2xl">
    <h1 class="font-display text-3xl font-bold leading-tight">
      Wednesday email
    </h1>

    <AccountLoading
      v-if="!saver"
      :failed="failed"
      @retry="refresh()"
    />
    <div
      v-else
      class="mt-2"
    >
      <AccountSection
        heading="The Wednesday email"
        heading-id="weekly-email"
        about="Picks for you and everything coming up around your area, every Wednesday."
        :state="saver.states.enableRecommendations"
        beside
      >
        <USwitch
          :model-value="saver.values.enableRecommendations"
          aria-labelledby="weekly-email"
          aria-describedby="weekly-email-about"
          class="mt-1"
          @update:model-value="change('enableRecommendations', $event, 'the Wednesday email')"
        />
      </AccountSection>

      <AccountSection
        heading="Your area"
        heading-id="your-area"
        about="The area you see first, and the one your emails cover. You can still look at events in any area."
        :state="saver.states.regionId"
      >
        <USelect
          :model-value="saver.values.regionId"
          :items="areas"
          placeholder="Choose your area"
          aria-labelledby="your-area"
          aria-describedby="your-area-about"
          class="w-full sm:w-72"
          @update:model-value="changeArea($event as string)"
        />
      </AccountSection>

      <AccountSection
        heading="Artist alerts"
        heading-id="artist-alerts"
        about="An email when an artist you follow announces a show around your area."
        :state="saver.states.notifyFavoriteArtists"
        beside
      >
        <USwitch
          :model-value="saver.values.notifyFavoriteArtists"
          aria-labelledby="artist-alerts"
          aria-describedby="artist-alerts-about"
          class="mt-1"
          @update:model-value="change('notifyFavoriteArtists', $event, 'artist alerts')"
        />
      </AccountSection>
    </div>
  </div>
</template>
