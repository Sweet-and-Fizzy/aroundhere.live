<script setup lang="ts">
// What following an artist, or adding a venue, does by email, worded for the
// visitor's own account so it never promises mail they will not get. The page
// hides it once they follow.
import { followNote, type NoteAccount } from '~/lib/followNote'

const props = defineProps<{
  kind: 'artist' | 'venue'
  /** The button shown to a signed-out visitor */
  followLabel: string
  loading?: boolean
  /** A venue's area: picks never include a venue outside the account's area */
  venueAreaId?: string | null
}>()
defineEmits<{ follow: [] }>()

const { loggedIn } = useUserSession()

interface Preferences {
  notifyFavoriteArtists: boolean
  enableRecommendations: boolean
  areaGetsMail: boolean
  weeklyEmailReaches: boolean
  region: { id: string; name: string } | null
}

// Only an account's own settings decide the wording, so they are read in the browser
const { data: preferences } = useLazyFetch<Preferences>('/api/user/preferences', {
  key: 'follow-note-preferences',
  server: false,
  immediate: loggedIn.value,
  watch: [loggedIn],
})

const account = computed<NoteAccount | null>(() => {
  const p = preferences.value
  if (!p) return null
  return {
    artistAlerts: p.notifyFavoriteArtists,
    picks: p.enableRecommendations,
    confirmed: p.weeklyEmailReaches,
    areaId: p.areaGetsMail ? p.region?.id ?? null : null,
    areaName: p.areaGetsMail ? p.region?.name ?? null : null,
  }
})

// Signed in but not yet loaded: nothing, rather than a promise that may not hold
const note = computed(() => {
  if (!loggedIn.value) return followNote(props.kind, null, props.venueAreaId)
  return account.value ? followNote(props.kind, account.value, props.venueAreaId) : null
})
</script>

<template>
  <div
    v-if="note"
    class="look-on-soft rounded-md bg-soft p-4 text-sm text-ink"
  >
    <p>{{ note.text }}</p>
    <NuxtLink
      v-if="note.link"
      :to="note.link.to"
      class="look-link mt-2 inline-block"
    >
      {{ note.link.label }}
    </NuxtLink>
    <UButton
      v-if="note.follow"
      class="mt-3"
      color="neutral"
      variant="outline"
      :loading="loading"
      @click="$emit('follow')"
    >
      {{ followLabel }}
    </UButton>
  </div>
</template>
