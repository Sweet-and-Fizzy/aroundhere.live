<script setup lang="ts">
// Areas the account's picks and artist emails cover besides its own
import { shallowRef } from 'vue'
import { areaLabel, includedAreas } from '~/lib/accountArea'
import { settingSaver, type SaveState, type SettingSaver } from '~/lib/accountSettings'

const { preferences, save } = useAccountPreferences()
const toast = useToast()

// One setting for each area, so each is saved as its own change
const saver = shallowRef<SettingSaver<Record<string, boolean>> | null>(null)
watch(preferences, (p) => {
  if (!p) return
  const now = includedAreas(p.availableRegions, p.extraAreaIds)
  if (saver.value) saver.value.accept(now)
  else saver.value = settingSaver(now, change => save({ extraAreas: change }))
}, { immediate: true })

// Every area but the account's own, which comes first. While its own gets no
// mail or picks none of these would either, so there is nothing to choose.
const choices = computed(() => {
  const p = preferences.value
  if (!p?.areaGetsMail || !saver.value) return []
  const known = saver.value.values
  return p.availableRegions
    .filter(r => r.id !== p.regionId && r.id in known)
    .map(r => ({ id: r.id, label: areaLabel(r.name) }))
    .sort((a, b) => a.label.localeCompare(b.label))
})

// How the section stands: a failure outlasts another area being saved
const state = computed<SaveState>(() => {
  const states = choices.value.map(area => saver.value?.states[area.id])
  return (['failed', 'saving', 'saved'] as const).find(s => states.includes(s)) ?? 'idle'
})

// A save can fail after the person has moved on, where this page can't say so
let open = true
onBeforeUnmount(() => { open = false })

async function change(id: string, on: boolean) {
  if (!saver.value || await saver.value.set(id, on) || open) return
  toast.add({ title: 'Your change to your areas didn\'t save. Please try again.', color: 'error' })
}
</script>

<template>
  <AccountSection
    v-if="saver && choices.length"
    heading="Also include"
    heading-id="extra-areas"
    about="Picks and artists you follow will cover these areas too. The Wednesday email lists the week in your own area and links to these."
    :state="state"
  >
    <div
      role="group"
      aria-labelledby="extra-areas"
      aria-describedby="extra-areas-about"
      class="grid gap-3 sm:grid-cols-2"
    >
      <UCheckbox
        v-for="area in choices"
        :key="area.id"
        :model-value="saver.values[area.id]"
        :label="area.label"
        @update:model-value="change(area.id, $event === true)"
      />
    </div>
  </AccountSection>
</template>
