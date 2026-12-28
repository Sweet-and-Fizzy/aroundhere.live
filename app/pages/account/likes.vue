<script setup lang="ts">
import { nextTick } from 'vue'
import { groupSaves, textSaver } from '~/lib/likesSaving'
import type { PickerItem } from '~/components/LikesPicker.vue'
import { SELECTABLE_EVENT_TYPES } from '~/composables/useEventTypeLabels'

useSeoMeta({ title: 'What you like - AroundHere.live' })

const { preferences, failed: settingsFailed, refresh: refreshSettings, save } = useAccountPreferences()
const { favorites, loaded, error: likesError, fetchFavorites, toggleArtist, toggleVenue, toggleGenre, toggleEventType } = useFavorites()
const { genreLabels } = useGenreLabels()
const { eventTypeLabels } = useEventTypeLabels()
const toast = useToast()

const preview = ref<{ refresh: (recalculate: boolean) => Promise<void> } | null>(null)

// A save can fail after the person has moved on, where this page can't say so
let open = true
onBeforeUnmount(() => { open = false })

// In your own words. Saved on leaving the box.
const MAX_WORDS = 500
const words = textSaver(text => save({ interestDescription: text.trim() }))
const { text: wordsText, state: wordsState } = words
watch(preferences, (p) => {
  if (p) words.accept(p.interestDescription ?? '')
}, { immediate: true })

async function saveWords() {
  if (await words.leave()) void preview.value?.refresh(true)
  else if (wordsState.value === 'failed' && !open) {
    toast.add({ title: 'What you wrote about what you like didn\'t save. Please try again.', color: 'error' })
  }
}

// Everything else saves as it is chosen. One change to a thing at a time.
type Group = 'genres' | 'types' | 'artists' | 'venues'
const groups = { genres: groupSaves(), types: groupSaves(), artists: groupSaves(), venues: groupSaves() }
const line = (group: Group) => ({ state: groups[group].state.value, problem: groups[group].problem.value })
const busy = reactive(new Set<string>())

async function change(group: Group, id: string, name: string, toggle: () => Promise<boolean>) {
  if (busy.has(id)) return
  busy.add(id)
  groups[group].start(id, name)
  const ok = await toggle()
  busy.delete(id)
  groups[group].finish(id, ok)
  if (!ok) {
    if (!open) toast.add({ title: `${name} didn't save. Please try again.`, color: 'error' })
    return
  }
  // Venues are matched directly, so only the rest need picks recalculated
  void preview.value?.refresh(group !== 'venues')
}

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label)
const genres = computed(() => Object.entries(genreLabels).map(([slug, label]) => ({ slug, label: String(label) })).sort(byLabel))
const types = SELECTABLE_EVENT_TYPES.map(slug => ({ slug: slug as string, label: eventTypeLabels[slug] ?? slug })).sort(byLabel)

const artists = computed<PickerItem[]>(() => favorites.value.artists.map(a => ({ id: a.id, name: a.name, to: `/artists/${a.slug}` })))
const venues = computed<PickerItem[]>(() => favorites.value.venues.map(v => ({ id: v.id, name: v.name, to: `/venues/${v.slug}` })))

async function findArtists(q: string): Promise<PickerItem[]> {
  const { artists: found } = await $fetch('/api/artists/search', { query: { q, limit: 8 } })
  return found.map(a => ({ id: a.id, name: a.name, to: `/artists/${a.slug}`, note: a.genres?.slice(0, 2).join(', ') || undefined }))
}
async function findVenues(q: string): Promise<PickerItem[]> {
  const { venues: found } = await $fetch('/api/venues/search', { query: { q, limit: 8 } })
  return found.map(v => ({ id: v.id, name: v.name, to: `/venues/${v.slug}`, note: v.city ?? undefined }))
}
const slugOf = (item: PickerItem) => item.to.split('/').pop()!
const changeArtist = (item: PickerItem) => change('artists', item.id, item.name, () => toggleArtist({ id: item.id, name: item.name, slug: slugOf(item) }))
const changeVenue = (item: PickerItem) => change('venues', item.id, item.name, () => toggleVenue({ id: item.id, name: item.name, slug: slugOf(item) }))

const likesBesidesVenues = computed(() => {
  const f = favorites.value
  return f.artists.length + f.genres.length + f.eventTypes.length > 0 || !!preferences.value?.interestDescription
})
const onlyVenues = computed(() => !likesBesidesVenues.value && favorites.value.venues.length > 0)
const anyLikes = computed(() => likesBesidesVenues.value || onlyVenues.value)
const getsEmail = computed(() => {
  const p = preferences.value
  return !!p && p.enableRecommendations && p.weeklyEmailReaches && p.areaGetsMail
})

const ready = computed(() => !!preferences.value && loaded.value)
const failedToLoad = computed(() => (!preferences.value && settingsFailed.value) || (!loaded.value && !!likesError.value))
function retry() {
  if (!preferences.value) void refreshSettings()
  if (!loaded.value) void fetchFavorites()
}

// A link to one section, as in the artist alert email, arrives before the
// sections are there
const route = useRoute()
onMounted(() => {
  watch(ready, async (isReady) => {
    if (!isReady || !route.hash) return
    await nextTick()
    document.getElementById(route.hash.slice(1))?.scrollIntoView()
  }, { immediate: true })
})
</script>

<template>
  <div>
    <h1 class="font-display text-3xl font-bold leading-tight">
      What you like
    </h1>
    <p class="mt-2 max-w-2xl text-mute">
      Your picks on the site and in the Wednesday email are chosen from this.
    </p>

    <AccountLoading
      v-if="!ready"
      :failed="failedToLoad"
      @retry="retry"
    />
    <div
      v-else
      class="mt-2 grid gap-x-12 xl:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div class="min-w-0">
        <AccountSection
          heading="In your own words"
          heading-id="likes-words"
          about="The kind of night out you're after. A sentence or two is plenty."
          :state="wordsState"
        >
          <UTextarea
            :model-value="wordsText"
            :rows="2"
            autoresize
            :maxlength="MAX_WORDS"
            placeholder="Indie rock and folk, small rooms, and lately some jazz"
            aria-labelledby="likes-words"
            aria-describedby="likes-words-about"
            @update:model-value="words.type(String($event ?? ''))"
            @blur="saveWords"
          />
        </AccountSection>

        <AccountSection
          heading="Kinds of music"
          heading-id="likes-genres"
          v-bind="line('genres')"
        >
          <div
            role="group"
            aria-labelledby="likes-genres"
            class="flex flex-wrap gap-2"
          >
            <button
              v-for="genre in genres"
              :key="genre.slug"
              type="button"
              class="look-choice"
              :aria-pressed="favorites.genres.includes(genre.slug)"
              @click="change('genres', genre.slug, genre.label, () => toggleGenre(genre.slug))"
            >
              {{ genre.label }}
            </button>
          </div>
        </AccountSection>

        <AccountSection
          heading="Kinds of event"
          heading-id="likes-types"
          about="Your Wednesday email lists music and the kinds you choose here, or every kind if you choose none."
          v-bind="line('types')"
        >
          <div
            role="group"
            aria-labelledby="likes-types"
            class="flex flex-wrap gap-2"
          >
            <button
              v-for="type in types"
              :key="type.slug"
              type="button"
              class="look-choice"
              :aria-pressed="favorites.eventTypes.includes(type.slug)"
              @click="change('types', type.slug, type.label, () => toggleEventType(type.slug))"
            >
              {{ type.label }}
            </button>
          </div>
        </AccountSection>

        <AccountSection
          heading="Artists you follow"
          heading-id="likes-artists"
          v-bind="line('artists')"
        >
          <LikesPicker
            heading-id="likes-artists"
            what="an artist"
            :chosen="artists"
            empty="Nobody yet. You can also press Follow on an artist's page."
            :search="findArtists"
            :busy="busy"
            @add="changeArtist"
            @remove="changeArtist"
          />
        </AccountSection>

        <AccountSection
          heading="My venues"
          heading-id="likes-venues"
          v-bind="line('venues')"
        >
          <LikesPicker
            heading-id="likes-venues"
            what="a venue"
            :chosen="venues"
            empty="None yet. You can also add one from its own page."
            :search="findVenues"
            :busy="busy"
            @add="changeVenue"
            @remove="changeVenue"
          />
        </AccountSection>
      </div>

      <div class="border-t border-line pt-6 xl:border-0">
        <LikesPreview
          ref="preview"
          class="xl:sticky xl:top-6"
          :any-likes="anyLikes"
          :only-venues="onlyVenues"
          :gets-email="getsEmail"
        />
      </div>
    </div>
  </div>
</template>
