<script setup lang="ts">
import { shallowRef } from 'vue'
import { settingSaver, type SettingSaver } from '~/lib/accountSettings'
import { emailAreaLine } from '~/lib/accountArea'

useSeoMeta({ title: 'Wednesday email - AroundHere.live' })

interface EmailSettings {
  enableRecommendations: boolean
  notifyFavoriteArtists: boolean
}

const { preferences, failed, refresh, save } = useAccountPreferences()
const toast = useToast()

const saver = shallowRef<SettingSaver<EmailSettings> | null>(null)
watch(preferences, (p) => {
  if (!p) return
  const now: EmailSettings = {
    enableRecommendations: p.enableRecommendations,
    notifyFavoriteArtists: p.notifyFavoriteArtists,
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

const areaLine = computed(() => saver.value && preferences.value && emailAreaLine({
  anyOn: saver.value.values.enableRecommendations || saver.value.values.notifyFavoriteArtists,
  areaName: preferences.value.region?.name ?? null,
  areaGetsMail: preferences.value.areaGetsMail,
  alsoCovers: preferences.value.followedAreas.slice(1).map(area => area.name),
}))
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
        about="Picks for you and what's on that week, every Wednesday."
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

      <p
        v-if="areaLine"
        class="border-t border-line pt-6"
      >
        {{ areaLine.text }} <NuxtLink
          to="/account/profile"
          class="look-link"
        >{{ areaLine.link }}</NuxtLink>
      </p>
    </div>
  </div>
</template>
