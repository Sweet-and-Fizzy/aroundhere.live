<script setup lang="ts">
// The account's area: what it sees first, and what its emails and picks cover
import { shallowRef } from 'vue'
import { areaLabel } from '~/lib/accountArea'
import { settingSaver, type SettingSaver } from '~/lib/accountSettings'

const { preferences, save } = useAccountPreferences()
const { followAccountArea } = useArea()
const { markChosen } = useAccountArea()
const toast = useToast()

const saver = shallowRef<SettingSaver<{ regionId: string | undefined }> | null>(null)
watch(preferences, (p) => {
  if (!p) return
  const now = { regionId: p.regionId ?? undefined }
  if (saver.value) saver.value.accept(now)
  else saver.value = settingSaver(now, save)
}, { immediate: true })

const areas = computed(() => (preferences.value?.availableRegions ?? [])
  .map(r => ({ label: areaLabel(r.name), value: r.id }))
  .sort((a, b) => a.label.localeCompare(b.label)))

// A save can fail after the person has moved on, where this page can't say so
let open = true
onBeforeUnmount(() => { open = false })

async function changeArea(regionId: string) {
  if (!saver.value) return
  const area = preferences.value?.availableRegions.find(r => r.id === regionId)
  if (!await saver.value.set('regionId', regionId)) {
    if (!open) toast.add({ title: 'Your change to your area didn\'t save. Please try again.', color: 'error' })
    return
  }
  // The account has an area now, and it is the one this device opens on
  markChosen()
  if (area) followAccountArea(area.slug)
}
</script>

<template>
  <AccountSection
    v-if="saver"
    heading="Your area"
    heading-id="your-area"
    about="What you see first, and what your picks and emails cover. You can still look at events in any area."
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
</template>
