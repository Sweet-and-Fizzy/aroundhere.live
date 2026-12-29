<script setup lang="ts">
definePageMeta({
  middleware: 'admin',
})

interface Artist {
  id: string
  name: string
  slug: string
  spotifyId: string | null
  spotifyName: string | null
  spotifyMatchConfidence: number | null
  spotifyMatchStatus: 'PENDING' | 'AUTO_MATCHED' | 'NEEDS_REVIEW' | 'VERIFIED' | 'NO_MATCH'
  spotifyPopularTracks: any // Can be array or other JsonValue types from Prisma serialization
  spotifyMatchSource: string | null
  spotifyMatchNote: string | null
  spotifyMatchFlagged: boolean
  eventCount: number
  nextEvent: {
    id: string
    title: string
    slug: string
    startsAt: string
  } | null
}

interface SpotifySearchResult {
  id: string
  name: string
  genres: string[]
  imageUrl: string | null
  spotifyUrl: string
}

interface Region {
  id: string
  name: string
  slug: string
}

interface Playlist {
  id: string
  playlistId: string
  name: string
  description: string | null
  regionId: string | null
  region: Region | null
  daysAhead: number
  syncEnabled: boolean
  lastSyncedAt: string | null
  lastSyncError: string | null
  trackCount: number
}

// Tabs - default to 'all' if there's a search query
const route = useRoute()
const initialSearch = (route.query.search as string) || ''
const activeTab = ref<'review' | 'matched' | 'verified' | 'pending' | 'nomatch' | 'all'>(initialSearch ? 'all' : 'review')

// Stats
const { data: stats, refresh: refreshStats } = await useFetch('/api/spotify/artists/stats')

// Artists list
const statusFilter = computed(() => {
  switch (activeTab.value) {
    case 'review': return 'NEEDS_REVIEW'
    case 'matched': return 'AUTO_MATCHED'
    case 'verified': return 'VERIFIED'
    case 'pending': return 'PENDING'
    case 'nomatch': return 'NO_MATCH'
    default: return undefined
  }
})

// Filter - initialize from URL query param
const filterQuery = ref(initialSearch)

// Debounce the filter query for server-side search
const debouncedFilter = ref(filterQuery.value)
let filterTimeout: ReturnType<typeof setTimeout>
watch(filterQuery, (val) => {
  clearTimeout(filterTimeout)
  filterTimeout = setTimeout(() => {
    debouncedFilter.value = val
  }, 300)
})

const { data: artistsData, refresh: refreshArtists } = await useFetch('/api/spotify/artists', {
  query: computed(() => ({
    status: statusFilter.value,
    search: debouncedFilter.value || undefined,
    limit: 100,
  })),
})

const artists = computed(() => artistsData.value?.artists || [])

// Search modal state
const showSearchModal = ref(false)
const searchingArtist = ref<Artist | null>(null)
const searchQuery = ref('')
const searchResults = ref<SpotifySearchResult[]>([])
const searching = ref(false)

// Actions
const saving = ref<string | null>(null)

function matchSourceLabel(source: string) {
  return { name: 'name', ai: 'the AI check', musicbrainz: 'MusicBrainz', manual: 'a person' }[source] ?? source
}

async function openSearchModal(artist: Artist) {
  searchingArtist.value = artist
  searchQuery.value = artist.name
  searchResults.value = []
  showSearchModal.value = true
  await searchSpotify()
}

async function searchSpotify() {
  if (!searchQuery.value.trim()) return

  searching.value = true
  try {
    const result = await $fetch('/api/spotify/search', {
      query: { q: searchQuery.value, limit: 10 },
    })
    searchResults.value = (result as any).artists || []
  } catch (error) {
    console.error('Search failed:', error)
  } finally {
    searching.value = false
  }
}

async function selectSpotifyMatch(spotifyId: string) {
  if (!searchingArtist.value) return

  saving.value = searchingArtist.value.id
  try {
    await $fetch(`/api/spotify/artists/${searchingArtist.value.id}`, {
      method: 'PATCH',
      body: { spotifyId },
    })
    showSearchModal.value = false
    searchingArtist.value = null
    refreshArtists()
    refreshStats()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to update artist')
  } finally {
    saving.value = null
  }
}

async function markNoMatch(artistId: string) {
  saving.value = artistId
  try {
    await $fetch(`/api/spotify/artists/${artistId}`, {
      method: 'PATCH',
      body: { status: 'NO_MATCH' },
    })
    refreshArtists()
    refreshStats()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to update artist')
  } finally {
    saving.value = null
  }
}

async function verifyMatch(artistId: string) {
  saving.value = artistId
  try {
    const artist = artists.value.find((a: Artist) => a.id === artistId)
    if (!artist?.spotifyId) return

    await $fetch(`/api/spotify/artists/${artistId}`, {
      method: 'PATCH',
      body: { spotifyId: artist.spotifyId },
    })
    refreshArtists()
    refreshStats()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to verify artist')
  } finally {
    saving.value = null
  }
}

async function resetToPending(artistId: string) {
  saving.value = artistId
  try {
    await $fetch(`/api/spotify/artists/${artistId}`, {
      method: 'PATCH',
      body: { status: 'PENDING' },
    })
    refreshArtists()
    refreshStats()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to reset artist')
  } finally {
    saving.value = null
  }
}

// Run matcher
const matching = ref(false)
const matchResult = ref<any>(null)

// Playlists
const { data: playlistsData, refresh: refreshPlaylists } = await useFetch('/api/spotify/playlists')
const playlists = computed(() => (playlistsData.value as any)?.playlists || [])

// Regions for playlist assignment
const { data: regionsData } = await useFetch('/api/regions')
const regions = computed(() => (regionsData.value as any)?.regions || [])

const showAddPlaylist = ref(false)
const newPlaylistId = ref('')
const newPlaylistName = ref('')
const newPlaylistRegionId = ref<string | null>(null)
const syncing = ref<string | null>(null)

async function addPlaylist() {
  if (!newPlaylistId.value.trim() || !newPlaylistName.value.trim()) return

  try {
    await $fetch('/api/spotify/playlists', {
      method: 'POST',
      body: {
        playlistId: newPlaylistId.value.trim(),
        name: newPlaylistName.value.trim(),
        regionId: newPlaylistRegionId.value || null,
      },
    })
    showAddPlaylist.value = false
    newPlaylistId.value = ''
    newPlaylistName.value = ''
    newPlaylistRegionId.value = null
    refreshPlaylists()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to add playlist')
  }
}

async function updatePlaylistRegion(playlist: Playlist, regionId: string | null) {
  try {
    await $fetch(`/api/spotify/playlists/${playlist.playlistId}`, {
      method: 'PATCH',
      body: { regionId },
    })
    refreshPlaylists()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to update playlist region')
  }
}

async function syncPlaylist(playlistId: string) {
  syncing.value = playlistId
  try {
    const result = await $fetch('/api/spotify/playlists/sync', {
      method: 'POST',
      body: { playlistId },
    })
    refreshPlaylists()
    const syncResult = (result as any).results?.[0]
    if (syncResult) {
      alert(`Synced! Added ${syncResult.tracksAdded}, removed ${syncResult.tracksRemoved}. Total: ${syncResult.totalTracks} tracks.`)
    }
  } catch (error: any) {
    alert(error.data?.message || 'Sync failed')
  } finally {
    syncing.value = null
  }
}

async function togglePlaylistSync(playlist: Playlist) {
  try {
    await $fetch(`/api/spotify/playlists/${playlist.playlistId}`, {
      method: 'PATCH',
      body: { syncEnabled: !playlist.syncEnabled },
    })
    refreshPlaylists()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to update playlist')
  }
}

async function removePlaylist(playlistId: string) {
  if (!confirm('Remove this playlist from sync? (The Spotify playlist itself will not be deleted.)')) return

  try {
    await $fetch(`/api/spotify/playlists/${playlistId}`, {
      method: 'DELETE',
    })
    refreshPlaylists()
  } catch (error: any) {
    alert(error.data?.message || 'Failed to remove playlist')
  }
}

async function runMatcher(limit = 20) {
  matching.value = true
  matchResult.value = null
  try {
    const result = await $fetch('/api/spotify/artists/match', {
      method: 'POST',
      body: { limit },
    })
    matchResult.value = result
    refreshArtists()
    refreshStats()
  } catch (error: any) {
    alert(error.data?.message || 'Matching failed')
  } finally {
    matching.value = false
  }
}

function confidenceColor(confidence: number | null): string {
  if (!confidence) return 'text-mute'
  if (confidence >= 0.7) return 'text-ink'
  return 'text-danger'
}

function matchStatusLabel(status: string): string {
  const label = status.replace('_', ' ').toLowerCase()
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function statusBadgeClass(status: string): string {
  return status === 'NEEDS_REVIEW' ? 'bg-marker text-on-marker' : 'bg-soft text-ink'
}

useSeoMeta({
  title: 'Admin - Spotify Integration',
  description: 'Manage Spotify artist matching',
})
</script>

<template>
  <div class="px-4 py-8 max-w-6xl mx-auto">
    <div class="flex justify-between items-start mb-6">
      <div>
        <h1 class="text-3xl font-bold">
          Spotify integration
        </h1>
        <p class="text-mute mt-1">
          Match artists to Spotify for playlist automation
        </p>
      </div>

      <div class="flex gap-2">
        <!-- Run Matcher Button -->
        <UButton
          :disabled="matching"
          color="primary"
          size="md"
          @click="runMatcher(20)"
        >
          <span
            v-if="matching"
            class="animate-spin h-4 w-4 border-2 border-on-ink border-t-transparent rounded-full"
          />
          {{ matching ? 'Matching...' : 'Run matcher (20)' }}
        </UButton>
      </div>
    </div>

    <!-- Stats Cards -->
    <div
      v-if="stats"
      class="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6"
    >
      <div class="border border-line rounded-lg p-4">
        <div class="text-2xl font-bold text-ink">
          {{ stats.pending }}
        </div>
        <div class="text-sm text-mute">
          Pending
        </div>
      </div>
      <div class="border border-line rounded-lg p-4">
        <div class="text-2xl font-bold text-ink">
          {{ stats.needsReview }}
        </div>
        <div class="text-sm text-mute">
          Needs review
        </div>
      </div>
      <div class="border border-line rounded-lg p-4">
        <div class="text-2xl font-bold text-ink">
          {{ stats.autoMatched }}
        </div>
        <div class="text-sm text-mute">
          Auto-matched
        </div>
      </div>
      <div class="border border-line rounded-lg p-4">
        <div class="text-2xl font-bold text-ink">
          {{ stats.verified }}
        </div>
        <div class="text-sm text-mute">
          Verified
        </div>
      </div>
      <div class="border border-line rounded-lg p-4">
        <div class="text-2xl font-bold text-ink">
          {{ stats.noMatch }}
        </div>
        <div class="text-sm text-mute">
          No match
        </div>
      </div>
    </div>

    <!-- Match Result -->
    <div
      v-if="matchResult"
      class="bg-soft border border-line rounded-lg p-4 mb-6 look-on-soft"
    >
      <div class="flex justify-between items-start">
        <div>
          <div class="font-medium text-ink">
            Matcher completed
          </div>
          <div class="text-sm text-ink mt-1">
            Processed {{ matchResult.job.processed }} artists:
            {{ matchResult.job.autoMatched }} auto-matched,
            {{ matchResult.job.needsReview }} need review,
            {{ matchResult.job.noMatch }} no match
          </div>
        </div>
        <button
          class="look-link"
          @click="matchResult = null"
        >
          ×
        </button>
      </div>
    </div>

    <!-- Playlists Section -->
    <div class="border border-line rounded-lg p-6 mb-6">
      <div class="flex justify-between items-center mb-4">
        <h2 class="text-lg font-semibold">
          Playlist sync
        </h2>
        <button
          class="text-sm look-link"
          @click="showAddPlaylist = !showAddPlaylist"
        >
          {{ showAddPlaylist ? 'Cancel' : '+ Add playlist' }}
        </button>
      </div>

      <!-- Add Playlist Form -->
      <div
        v-if="showAddPlaylist"
        class="mb-4 p-4 bg-soft rounded-lg"
      >
        <div class="grid gap-4 mb-3 sm:grid-cols-3">
          <div>
            <label class="block text-sm font-medium text-ink mb-1">Spotify playlist ID</label>
            <input
              v-model="newPlaylistId"
              type="text"
              placeholder="e.g. 37i9dQZF1DXcBWIGoYBM5M"
              class="w-full px-3 py-2 border-[1.5px] border-ink bg-paper placeholder:text-mute rounded-lg text-sm"
            >
            <p class="text-xs text-mute mt-1">
              Find in playlist URL after /playlist/
            </p>
          </div>
          <div>
            <label class="block text-sm font-medium text-ink mb-1">Display name</label>
            <input
              v-model="newPlaylistName"
              type="text"
              placeholder="e.g. Raleigh Live Music"
              class="w-full px-3 py-2 border-[1.5px] border-ink bg-paper placeholder:text-mute rounded-lg text-sm"
            >
          </div>
          <div>
            <label class="block text-sm font-medium text-ink mb-1">Region</label>
            <select
              v-model="newPlaylistRegionId"
              class="w-full px-3 py-2 border-[1.5px] border-ink bg-paper placeholder:text-mute rounded-lg text-sm"
            >
              <option :value="null">
                Main playlist (not Boston or New York)
              </option>
              <option
                v-for="region in regions"
                :key="region.id"
                :value="region.id"
              >
                {{ region.name }}
              </option>
            </select>
          </div>
        </div>
        <UButton
          :disabled="!newPlaylistId.trim() || !newPlaylistName.trim()"
          color="primary"
          size="md"
          @click="addPlaylist"
        >
          Add playlist
        </UButton>
      </div>

      <!-- Playlists List -->
      <div
        v-if="playlists.length === 0 && !showAddPlaylist"
        class="text-center text-mute py-4"
      >
        No playlists configured yet. Add one to start syncing!
      </div>

      <div
        v-else
        class="space-y-3"
      >
        <div
          v-for="playlist in playlists"
          :key="playlist.id"
          class="flex flex-wrap items-center justify-between gap-2 p-3 border rounded-lg"
          :class="playlist.syncEnabled ? 'border-line' : 'border-line bg-soft opacity-60'"
        >
          <div class="flex-1">
            <div class="flex items-center gap-2">
              <span class="font-medium">{{ playlist.name }}</span>
              <a
                :href="`https://open.spotify.com/playlist/${playlist.playlistId}`"
                target="_blank"
                class="text-ink"
                title="Open in Spotify"
              >
                <UIcon
                  name="i-heroicons-arrow-top-right-on-square"
                  class="w-4 h-4"
                />
              </a>
              <span
                v-if="!playlist.syncEnabled"
                class="text-xs text-mute bg-soft px-2 py-0.5 rounded"
              >
                Paused
              </span>
            </div>
            <div class="text-sm text-mute flex flex-wrap items-center gap-2">
              <select
                :value="playlist.regionId || ''"
                class="text-xs border-[1.5px] border-ink bg-paper placeholder:text-mute rounded px-1 py-0.5"
                @change="updatePlaylistRegion(playlist, ($event.target as HTMLSelectElement).value || null)"
              >
                <option value="">
                  Main playlist (not Boston or New York)
                </option>
                <option
                  v-for="region in regions"
                  :key="region.id"
                  :value="region.id"
                >
                  {{ region.name }}
                </option>
              </select>
              <span>·</span>
              {{ playlist.trackCount }} tracks
              <span v-if="playlist.lastSyncedAt">
                · Last sync: {{ new Date(playlist.lastSyncedAt).toLocaleString() }}
              </span>
              <span
                v-if="playlist.lastSyncError"
                class="text-danger"
              >
                · Error: {{ playlist.lastSyncError }}
              </span>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              :disabled="syncing === playlist.playlistId"
              class="text-sm look-link disabled:opacity-50 px-3 py-1"
              @click="syncPlaylist(playlist.playlistId)"
            >
              {{ syncing === playlist.playlistId ? 'Syncing...' : 'Sync now' }}
            </button>
            <button
              class="text-sm text-mute hover:text-ink px-3 py-1"
              @click="togglePlaylistSync(playlist)"
            >
              {{ playlist.syncEnabled ? 'Pause' : 'Resume' }}
            </button>
            <button
              class="text-sm look-link look-link-danger px-2 py-1"
              title="Remove from sync"
              @click="removePlaylist(playlist.playlistId)"
            >
              <UIcon
                name="i-heroicons-trash"
                class="w-4 h-4"
              />
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Search and Tabs -->
    <div class="flex items-center gap-4 mb-4">
      <div class="relative flex-1 max-w-xs">
        <UIcon
          name="i-heroicons-magnifying-glass"
          class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-mute"
        />
        <input
          v-model="filterQuery"
          type="text"
          placeholder="Filter artists..."
          class="w-full pl-9 pr-3 py-2 border-[1.5px] border-ink bg-paper placeholder:text-mute rounded-lg text-sm"
        >
      </div>
    </div>

    <!-- Tabs -->
    <div class="mb-6">
      <nav
        aria-label="Artists by match status"
        class="flex gap-2 flex-wrap"
      >
        <button
          type="button"
          class="look-choice"
          :aria-pressed="activeTab === 'review'"
          @click="activeTab = 'review'"
        >
          Needs review ({{ (stats?.needsReview || 0) + (stats?.flagged || 0) }})
        </button>
        <button
          type="button"
          class="look-choice"
          :aria-pressed="activeTab === 'verified'"
          @click="activeTab = 'verified'"
        >
          Verified ({{ stats?.verified || 0 }})
        </button>
        <button
          type="button"
          class="look-choice"
          :aria-pressed="activeTab === 'matched'"
          @click="activeTab = 'matched'"
        >
          Auto-matched ({{ stats?.autoMatched || 0 }})
        </button>
        <button
          type="button"
          class="look-choice"
          :aria-pressed="activeTab === 'pending'"
          @click="activeTab = 'pending'"
        >
          Pending ({{ stats?.pending || 0 }})
        </button>
        <button
          type="button"
          class="look-choice"
          :aria-pressed="activeTab === 'nomatch'"
          @click="activeTab = 'nomatch'"
        >
          No match ({{ stats?.noMatch || 0 }})
        </button>
        <button
          type="button"
          class="look-choice"
          :aria-pressed="activeTab === 'all'"
          @click="activeTab = 'all'"
        >
          All ({{ stats?.total || 0 }})
        </button>
      </nav>
    </div>

    <!-- Artists Table -->
    <div class="border border-line rounded-lg overflow-auto max-h-[70vh]">
      <table class="min-w-full divide-y divide-line">
        <thead class="bg-soft">
          <tr>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Artist
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Spotify match
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Confidence
            </th>
            <th class="px-6 py-3 text-left text-mute text-sm font-semibold">
              Status
            </th>
            <th class="px-6 py-3 text-right text-mute text-sm font-semibold">
              Actions
            </th>
          </tr>
        </thead>
        <tbody class="bg-paper divide-y divide-line">
          <tr
            v-for="artist in artists"
            :key="artist.id"
          >
            <td class="px-6 py-4">
              <div class="font-medium text-ink">
                {{ artist.name }}
              </div>
              <div class="text-sm text-mute">
                {{ artist.eventCount }} event{{ artist.eventCount === 1 ? '' : 's' }}
              </div>
              <div
                v-if="artist.spotifyMatchFlagged"
                class="mt-1 text-xs font-medium text-ink"
              >
                Unsure on re-check. Still in playlists.
              </div>
              <div
                v-if="artist.spotifyMatchNote || artist.spotifyMatchSource"
                class="mt-1 text-xs text-mute max-w-md"
              >
                <span v-if="artist.spotifyMatchSource">Decided by {{ matchSourceLabel(artist.spotifyMatchSource) }}.</span>
                {{ artist.spotifyMatchNote }}
              </div>
              <div
                v-if="artist.nextEvent"
                class="mt-1"
              >
                <NuxtLink
                  :to="`/events/${artist.nextEvent.slug}`"
                  target="_blank"
                  class="text-xs look-link"
                >
                  Next: {{ artist.nextEvent.title }}
                </NuxtLink>
              </div>
            </td>
            <td class="px-6 py-4">
              <div
                v-if="artist.spotifyName"
                class="flex items-center gap-2"
              >
                <span>{{ artist.spotifyName }}</span>
                <a
                  v-if="artist.spotifyId"
                  :href="`https://open.spotify.com/artist/${artist.spotifyId}`"
                  target="_blank"
                  class="text-ink"
                  title="Open in Spotify"
                >
                  <UIcon
                    name="i-heroicons-arrow-top-right-on-square"
                    class="w-4 h-4"
                  />
                </a>
              </div>
              <span
                v-else
                class="text-mute"
              >—</span>
            </td>
            <td class="px-6 py-4">
              <span
                v-if="artist.spotifyMatchConfidence"
                :class="confidenceColor(artist.spotifyMatchConfidence)"
                class="font-medium"
              >
                {{ Math.round(artist.spotifyMatchConfidence * 100) }}%
              </span>
              <span
                v-else
                class="text-mute"
              >—</span>
            </td>
            <td class="px-6 py-4">
              <span
                class="px-2 py-1 text-xs font-medium rounded"
                :class="statusBadgeClass(artist.spotifyMatchStatus)"
              >
                {{ matchStatusLabel(artist.spotifyMatchStatus) }}
              </span>
            </td>
            <td class="px-6 py-4 text-right">
              <div class="flex justify-end gap-2">
                <!-- For NEEDS_REVIEW: Verify or Reject -->
                <template v-if="artist.spotifyMatchStatus === 'NEEDS_REVIEW'">
                  <UButton
                    :disabled="saving === artist.id"
                    color="primary"
                    variant="solid"
                    size="xs"
                    icon="i-heroicons-check-circle"
                    square
                    title="Verify match"
                    @click="verifyMatch(artist.id)"
                  />
                  <UButton
                    :disabled="saving === artist.id"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    icon="i-heroicons-magnifying-glass"
                    square
                    title="Search for artist"
                    @click="openSearchModal(artist)"
                  />
                  <UButton
                    :disabled="saving === artist.id"
                    color="error"
                    variant="outline"
                    size="xs"
                    icon="i-heroicons-x-circle"
                    square
                    title="Mark as no match"
                    @click="markNoMatch(artist.id)"
                  />
                </template>

                <!-- For AUTO_MATCHED: Verify or Change -->
                <template v-else-if="artist.spotifyMatchStatus === 'AUTO_MATCHED'">
                  <UButton
                    :disabled="saving === artist.id"
                    color="primary"
                    variant="solid"
                    size="xs"
                    icon="i-heroicons-check-circle"
                    square
                    title="Verify match"
                    @click="verifyMatch(artist.id)"
                  />
                  <UButton
                    :disabled="saving === artist.id"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    icon="i-heroicons-pencil-square"
                    square
                    title="Change match"
                    @click="openSearchModal(artist)"
                  />
                  <UButton
                    v-if="artist.spotifyMatchFlagged"
                    :disabled="saving === artist.id"
                    color="error"
                    variant="outline"
                    size="xs"
                    icon="i-heroicons-x-circle"
                    square
                    title="Mark as no match"
                    @click="markNoMatch(artist.id)"
                  />
                </template>

                <!-- For VERIFIED: Allow changing -->
                <template v-else-if="artist.spotifyMatchStatus === 'VERIFIED'">
                  <UButton
                    :disabled="saving === artist.id"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    icon="i-heroicons-pencil-square"
                    square
                    title="Change match"
                    @click="openSearchModal(artist)"
                  />
                  <UButton
                    :disabled="saving === artist.id"
                    color="error"
                    variant="outline"
                    size="xs"
                    icon="i-heroicons-trash"
                    square
                    title="Remove match"
                    @click="markNoMatch(artist.id)"
                  />
                </template>

                <!-- For others: Search or Reset -->
                <template v-else>
                  <UButton
                    :disabled="saving === artist.id"
                    color="primary"
                    variant="solid"
                    size="xs"
                    icon="i-heroicons-magnifying-glass"
                    square
                    title="Search for artist"
                    @click="openSearchModal(artist)"
                  />
                  <UButton
                    v-if="artist.spotifyMatchStatus !== 'PENDING'"
                    :disabled="saving === artist.id"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    icon="i-heroicons-arrow-path"
                    square
                    title="Reset to pending"
                    @click="resetToPending(artist.id)"
                  />
                </template>
              </div>
            </td>
          </tr>
          <tr v-if="artists.length === 0">
            <td
              colspan="5"
              class="px-6 py-8 text-center text-mute"
            >
              No artists found.
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Search Modal -->
    <UModal
      v-model:open="showSearchModal"
      class="max-w-2xl"
    >
      <template #header>
        <div>
          <h2 class="text-xl font-bold">
            Search Spotify
          </h2>
          <p class="text-sm text-mute">
            Finding match for: {{ searchingArtist?.name }}
          </p>
        </div>
      </template>

      <template #body>
        <!-- Search Input -->
        <div class="flex gap-2 mb-4">
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Search Spotify..."
            class="flex-1 px-4 py-2 border-[1.5px] border-ink bg-paper placeholder:text-mute rounded-lg"
            @keyup.enter="searchSpotify"
          >
          <UButton
            :disabled="searching"
            color="primary"
            size="md"
            @click="searchSpotify"
          >
            {{ searching ? 'Searching...' : 'Search' }}
          </UButton>
        </div>

        <!-- Results (scrollable) -->
        <div class="max-h-96 overflow-y-auto">
          <div
            v-if="searchResults.length === 0 && !searching"
            class="text-center text-mute py-8"
          >
            No results. Try a different search.
          </div>

          <div class="space-y-2">
            <button
              v-for="result in searchResults"
              :key="result.id"
              :disabled="saving === searchingArtist?.id"
              class="w-full text-left p-4 border border-line rounded-lg hover:bg-soft disabled:opacity-50 flex items-center gap-4"
              @click="selectSpotifyMatch(result.id)"
            >
              <img
                v-if="result.imageUrl"
                :src="result.imageUrl"
                :alt="result.name"
                class="w-12 h-12 rounded-full object-cover"
              >
              <div
                v-else
                class="w-12 h-12 rounded-full bg-soft flex items-center justify-center"
              >
                <UIcon
                  name="i-heroicons-user"
                  class="w-6 h-6 text-mute"
                />
              </div>
              <div class="flex-1 min-w-0">
                <div class="font-medium text-ink">
                  {{ result.name }}
                </div>
                <div
                  v-if="result.genres?.length"
                  class="text-sm text-mute truncate"
                >
                  {{ result.genres.slice(0, 3).join(', ') }}
                </div>
              </div>
            </button>
          </div>
        </div>
      </template>

      <template #footer>
        <UButton
          :disabled="saving === searchingArtist?.id"
          color="neutral"
          variant="outline"
          block
          @click="searchingArtist && markNoMatch(searchingArtist.id); showSearchModal = false"
        >
          Artist not on Spotify - Mark as No Match
        </UButton>
      </template>
    </UModal>
  </div>
</template>
