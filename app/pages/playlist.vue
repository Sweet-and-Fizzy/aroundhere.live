<script setup lang="ts">
import { noPlaylistYet } from '~~/shared/utils/mainPlaylist'

interface Region {
  id: string
  name: string
  slug: string
}

interface Playlist {
  id: string
  playlistId: string
  name: string
  regionId: string | null
  region: Region | null
  syncEnabled: boolean
  lastSyncedAt: string | null
  trackCount: number
}

// Get all playlists
const { data: playlistData } = await useFetch('/api/spotify/playlists')

const allPlaylists = computed(() => {
  return ((playlistData.value as any)?.playlists || []) as Playlist[]
})

// Get enabled playlists only
const enabledPlaylists = computed(() => {
  return allPlaylists.value.filter(p => p.syncEnabled)
})

// Get user's current region from composable
const { region: currentRegion, loaded: regionLoaded } = useCurrentRegion()

// Selected region (null = the site-wide playlist)
const selectedRegionId = ref<string | null>(null)

// Initialize selection based on user's region
onMounted(() => {
  // Check localStorage first for previous selection
  const savedSelection = localStorage.getItem('playlistRegion')
  if (savedSelection !== null) {
    // Empty string means "all regions", otherwise it's a region ID
    selectedRegionId.value = savedSelection === '' ? null : savedSelection
  } else if (currentRegion.value?.id) {
    // Default to user's current region if they have one
    selectedRegionId.value = currentRegion.value.id
  }
})

// Also watch for when region loads (may happen after mount)
watch([regionLoaded, currentRegion], ([loaded, region]) => {
  // Only set if no previous selection was saved and we haven't already set it
  if (loaded && region?.id && localStorage.getItem('playlistRegion') === null) {
    selectedRegionId.value = region.id
  }
}, { immediate: true })

// Save selection to localStorage when it changes
watch(selectedRegionId, (newVal) => {
  localStorage.setItem('playlistRegion', newVal ?? '')
})

// Current playlist based on selection
const playlist = computed(() => {
  if (enabledPlaylists.value.length === 0) return null

  // If a specific region is selected, find matching playlist
  if (selectedRegionId.value) {
    const regionPlaylist = enabledPlaylists.value.find(p => p.regionId === selectedRegionId.value)
    if (regionPlaylist) return regionPlaylist
  }

  // Fall back to global playlist (regionId: null) or first available
  const globalPlaylist = enabledPlaylists.value.find(p => p.regionId === null)
  return globalPlaylist || enabledPlaylists.value[0]
})

// Available regions for the dropdown (from playlists that have regions)
const availableRegions = computed(() => {
  const regions: Region[] = []
  const seen = new Set<string>()

  for (const p of enabledPlaylists.value) {
    if (p.region && !seen.has(p.region.id)) {
      seen.add(p.region.id)
      regions.push(p.region)
    }
  }

  return regions.sort((a, b) => a.name.localeCompare(b.name))
})

// Check if we have a global playlist
const hasGlobalPlaylist = computed(() => {
  return enabledPlaylists.value.some(p => p.regionId === null)
})

// Show region selector only if there are multiple options
const showRegionSelector = computed(() => {
  const options = availableRegions.value.length + (hasGlobalPlaylist.value ? 1 : 0)
  return options > 1
})

// The menu can't hold an empty value, so the site-wide playlist has a name of its own.
// It leaves out the big cities (see shared/utils/mainPlaylist.ts).
const ALL_AREAS = 'all'
const areaOptions = computed(() => [
  ...(hasGlobalPlaylist.value ? [{ label: 'Everywhere except Boston and New York', value: ALL_AREAS }] : []),
  ...availableRegions.value.map(r => ({ label: r.name.charAt(0).toUpperCase() + r.name.slice(1), value: r.id })),
])
// Named for the playlist that is showing, which may stand in for an area without one
const shownArea = computed({
  get: () => playlist.value?.regionId ?? ALL_AREAS,
  set: (value: string) => { selectedRegionId.value = value === ALL_AREAS ? null : value },
})

const note = computed(() => noPlaylistYet(currentRegion.value, playlist.value))

const updatedOn = computed(() => playlist.value?.lastSyncedAt
  ? new Date(playlist.value.lastSyncedAt).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  : null)

const embedUrl = computed(() => {
  if (!playlist.value?.playlistId) return ''
  return `https://open.spotify.com/embed/playlist/${playlist.value.playlistId}?utm_source=generator&theme=0`
})

const spotifyUrl = computed(() => {
  if (!playlist.value?.playlistId) return ''
  return `https://open.spotify.com/playlist/${playlist.value.playlistId}`
})

const config = useRuntimeConfig()
const canonicalUrl = `${config.public.siteUrl}/playlist`

useSeoMeta({
  title: 'Live music playlist - AroundHere.live',
  description: 'Songs by artists with shows coming up nearby, on Spotify. Updated every day.',
  // Open Graph
  ogTitle: 'Live music playlist - AroundHere.live',
  ogDescription: 'Songs by artists with shows coming up nearby, on Spotify. Updated every day.',
  ogUrl: canonicalUrl,
  ogType: 'music.playlist',
  ogImage: `${config.public.siteUrl}/og-image-playlist.png?v=2`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: 'Live music playlist - AroundHere.live',
  twitterDescription: 'Songs by artists with shows coming up nearby, on Spotify. Updated every day.',
  twitterImage: `${config.public.siteUrl}/og-image-playlist.png?v=2`,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})
</script>

<template>
  <div class="mx-auto max-w-3xl py-4 text-ink sm:py-8">
    <h1 class="font-display text-3xl font-bold leading-tight sm:text-4xl">
      Live music playlist
    </h1>
    <p class="mt-4 text-lg">
      Songs by artists with shows coming up nearby, updated every day.
    </p>

    <div
      v-if="playlist"
      class="mt-6"
    >
      <div class="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <USelect
          v-if="showRegionSelector"
          v-model="shownArea"
          :items="areaOptions"
          aria-label="Area"
          class="w-full sm:w-96"
        />
        <a
          :href="spotifyUrl"
          target="_blank"
          rel="noopener"
          class="look-link"
        >Open in Spotify</a>
      </div>

      <p
        v-if="note"
        class="mb-4"
      >
        {{ note }}
      </p>

      <iframe
        v-if="embedUrl"
        :src="embedUrl"
        title="The playlist on Spotify"
        width="100%"
        height="500"
        frameborder="0"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        loading="lazy"
        class="w-full rounded-xl bg-soft"
      />
      <!-- The date depends on the visitor's own time zone -->
      <ClientOnly>
        <p
          v-if="updatedOn"
          class="mt-2 text-sm text-mute"
        >
          Last updated {{ updatedOn }}
        </p>
      </ClientOnly>

      <section
        class="mt-10"
        aria-labelledby="playlist-how"
      >
        <h2
          id="playlist-how"
          class="text-2xl font-bold"
        >
          How it works
        </h2>
        <ul class="mt-2 list-disc space-y-2 pl-5">
          <li>We look on Spotify for the artists with local shows coming up.</li>
          <li>Each one gets 2 to 4 songs, more if they're playing soon.</li>
          <li>The soonest shows come first.</li>
          <li>Once a show is over, its songs come off the list.</li>
        </ul>
      </section>
    </div>

    <p
      v-else
      class="mt-6"
    >
      There's no playlist here yet. <NuxtLink
        to="/"
        class="look-link"
      >See what's on</NuxtLink>
    </p>
  </div>
</template>
