<script setup lang="ts">
import { artistNamed } from '~/lib/artistSearch'

interface Artist {
  id: string
  name: string
  slug: string
  genres?: string[]
  isLocal?: boolean
  spotifyId?: string | null
  spotifyName?: string | null
  spotifyMatchStatus?: string
  eventCount?: number
}

interface EventArtist {
  id: string
  artistId: string
  order: number
  setTime?: string | null
  artist: Artist
}

const props = defineProps<{
  eventId: string
  initialArtists: EventArtist[]
}>()

const emit = defineEmits<{
  updated: []
}>()

const toast = useToast()
const artists = ref<EventArtist[]>([...props.initialArtists])

// Watch for external changes
watch(() => props.initialArtists, (newArtists) => {
  artists.value = [...newArtists]
}, { deep: true })

// Search state
const searchQuery = ref('')
const searchResults = ref<Artist[]>([])
const searching = ref(false)
const showSearch = ref(false)
let searchTimeout: ReturnType<typeof setTimeout>

// Edit artist name state
const editingArtistId = ref<string | null>(null)
const editingName = ref('')

// Loading states
const saving = ref(false)
const removingId = ref<string | null>(null)

// Duplicate detection state
const similarArtists = ref<Artist[]>([])
const showDuplicateWarning = ref(false)
const pendingArtistName = ref('')

async function searchArtists() {
  if (searchQuery.value.length < 2) {
    searchResults.value = []
    return
  }

  searching.value = true
  try {
    const result = await $fetch('/api/artists/search', {
      query: { q: searchQuery.value, limit: 10 },
    })
    searchResults.value = (result as any).artists || []
  } catch {
    searchResults.value = []
  } finally {
    searching.value = false
  }
}

function onSearchInput() {
  clearTimeout(searchTimeout)
  searchTimeout = setTimeout(searchArtists, 300)
}

async function addExistingArtist(artist: Artist) {
  // Check if already added
  if (artists.value.some(a => a.artistId === artist.id)) {
    toast.add({ title: 'Artist already added', color: 'warning' })
    return
  }

  saving.value = true
  try {
    const result = await $fetch(`/api/events/${props.eventId}/artists`, {
      method: 'POST',
      body: { artistId: artist.id },
    })
    artists.value.push(result as EventArtist)
    searchQuery.value = ''
    searchResults.value = []
    showSearch.value = false
    emit('updated')
    toast.add({ title: `Added ${artist.name}`, color: 'success' })
  } catch (error: any) {
    toast.add({ title: error.data?.message || 'Failed to add artist', color: 'error' })
  } finally {
    saving.value = false
  }
}

async function createAndAddArtist() {
  const name = searchQuery.value.trim()
  if (name.length < 2) {
    toast.add({ title: 'Artist name too short', color: 'warning' })
    return
  }

  // Check for similar artists first
  try {
    const result = await $fetch('/api/artists/similar', {
      query: { name, threshold: 0.7, limit: 5 },
    })
    const similar = (result as any).similar || []

    // If there are highly similar artists, show warning
    if (similar.length > 0 && similar.some((a: any) => a.similarity >= 0.85)) {
      similarArtists.value = similar
      pendingArtistName.value = name
      showDuplicateWarning.value = true
      return
    }
  } catch {
    // If similarity check fails, proceed anyway
  }

  // No duplicates found, create the artist
  await doCreateArtist(name)
}

async function doCreateArtist(name: string) {
  saving.value = true
  try {
    const result = await $fetch(`/api/events/${props.eventId}/artists`, {
      method: 'POST',
      body: { artistName: name },
    })
    artists.value.push(result as EventArtist)
    searchQuery.value = ''
    searchResults.value = []
    showSearch.value = false
    showDuplicateWarning.value = false
    similarArtists.value = []
    pendingArtistName.value = ''
    emit('updated')
    toast.add({ title: `Created and added ${name}`, color: 'success' })
  } catch (error: any) {
    toast.add({ title: error.data?.message || 'Failed to create artist', color: 'error' })
  } finally {
    saving.value = false
  }
}

function addTyped() {
  const match = artistNamed(searchResults.value, searchQuery.value)
  if (match) addExistingArtist(match)
  else createAndAddArtist()
}

function confirmCreateArtist() {
  doCreateArtist(pendingArtistName.value)
}

function cancelCreateArtist() {
  showDuplicateWarning.value = false
  similarArtists.value = []
  pendingArtistName.value = ''
}

function useSimilarArtist(artist: Artist) {
  showDuplicateWarning.value = false
  similarArtists.value = []
  pendingArtistName.value = ''
  addExistingArtist(artist)
}

async function removeArtist(artistId: string) {
  const artist = artists.value.find(a => a.artistId === artistId)
  if (!artist) return

  removingId.value = artistId
  try {
    await $fetch(`/api/events/${props.eventId}/artists/${artistId}`, {
      method: 'DELETE',
    })
    artists.value = artists.value.filter(a => a.artistId !== artistId)
    emit('updated')
    toast.add({ title: `Removed ${artist.artist.name}`, color: 'success' })
  } catch (error: any) {
    toast.add({ title: error.data?.message || 'Failed to remove artist', color: 'error' })
  } finally {
    removingId.value = null
  }
}

async function moveArtist(artistId: string, direction: 'up' | 'down') {
  const index = artists.value.findIndex(a => a.artistId === artistId)
  if (index === -1) return

  const newOrder = direction === 'up' ? index : index + 2 // 1-indexed

  if (newOrder < 1 || newOrder > artists.value.length) return

  saving.value = true
  try {
    await $fetch(`/api/events/${props.eventId}/artists/${artistId}`, {
      method: 'PATCH',
      body: { order: newOrder },
    })

    // Refresh the list
    const result = await $fetch(`/api/events/${props.eventId}/artists`)
    artists.value = (result as any).artists || []
    emit('updated')
  } catch (error: any) {
    toast.add({ title: error.data?.message || 'Failed to reorder', color: 'error' })
  } finally {
    saving.value = false
  }
}

function startEditingName(artist: EventArtist) {
  editingArtistId.value = artist.artistId
  editingName.value = artist.artist.name
}

function cancelEditingName() {
  editingArtistId.value = null
  editingName.value = ''
}

async function saveArtistName(artistId: string) {
  const newName = editingName.value.trim()
  if (newName.length < 1) {
    toast.add({ title: 'Name cannot be empty', color: 'warning' })
    return
  }

  saving.value = true
  try {
    const result = await $fetch(`/api/artists/${artistId}`, {
      method: 'PATCH',
      body: { name: newName },
    })

    // Update local state
    const artist = artists.value.find(a => a.artistId === artistId)
    if (artist) {
      artist.artist.name = (result as any).name
      artist.artist.slug = (result as any).slug
    }

    editingArtistId.value = null
    editingName.value = ''
    emit('updated')
    toast.add({ title: 'Artist name updated', color: 'success' })
  } catch (error: any) {
    toast.add({ title: error.data?.message || 'Failed to update name', color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-3">
    <!-- Search/Add Section -->
    <div
      v-if="showSearch"
      class="bg-soft rounded-lg p-3 space-y-3"
    >
      <div class="flex gap-2">
        <div class="relative flex-1">
          <UInput
            v-model="searchQuery"
            placeholder="Search for an artist"
            icon="i-heroicons-magnifying-glass"
            size="sm"
            aria-label="Search for an artist"
            autocomplete="off"
            @input="onSearchInput"
            @keydown.enter.prevent
            @keyup.enter="addTyped"
          />
        </div>
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-x-mark"
          aria-label="Stop adding"
          @click="showSearch = false; searchQuery = ''; searchResults = []"
        />
      </div>

      <!-- Search Results -->
      <div
        v-if="searchResults.length > 0"
        class="space-y-1"
      >
        <button
          v-for="result in searchResults"
          :key="result.id"
          type="button"
          class="w-full text-left px-3 py-2 rounded-lg hover:bg-marker hover:text-on-marker flex items-center justify-between gap-2 transition-colors"
          :disabled="saving"
          @click="addExistingArtist(result)"
        >
          <div class="min-w-0">
            <div class="font-medium text-sm truncate">
              {{ result.name }}
            </div>
            <div class="text-xs flex items-center gap-2">
              <span>{{ result.eventCount }} events</span>
              <span
                v-if="result.spotifyMatchStatus"
              >
                {{ result.spotifyMatchStatus === 'VERIFIED' ? 'Verified on Spotify' : result.spotifyMatchStatus === 'AUTO_MATCHED' ? 'On Spotify' : '' }}
              </span>
            </div>
          </div>
          <UIcon
            name="i-heroicons-plus"
            class="w-4 h-4"
          />
        </button>
      </div>

      <!-- Create New Option -->
      <div
        v-if="searchQuery.length >= 2 && !searchResults.some(r => r.name.toLowerCase() === searchQuery.toLowerCase())"
        class="pt-2 border-t border-line"
      >
        <button
          type="button"
          class="w-full text-left px-3 py-2 rounded-lg hover:bg-marker hover:text-on-marker flex items-center justify-between gap-2 transition-colors"
          :disabled="saving"
          @click="createAndAddArtist"
        >
          <div class="flex items-center gap-2">
            <UIcon
              name="i-heroicons-plus-circle"
              class="w-4 h-4"
            />
            <span class="text-sm font-medium">Add "{{ searchQuery }}" as a new artist</span>
          </div>
        </button>
      </div>

      <div
        v-if="searching"
        class="text-center text-sm text-mute py-2"
      >
        Searching
      </div>

      <!-- Duplicate Warning -->
      <div
        v-if="showDuplicateWarning"
        class="mt-3 p-3 bg-paper border-l-4 border-ink rounded-md space-y-3"
      >
        <div class="text-sm">
          We already have a name close to that. Did you mean one of these?
        </div>
        <div class="space-y-1">
          <button
            v-for="similar in similarArtists"
            :key="similar.id"
            type="button"
            class="w-full text-left px-3 py-2 rounded border border-line hover:bg-marker hover:text-on-marker flex items-center justify-between"
            @click="useSimilarArtist(similar)"
          >
            <div>
              <span class="font-medium text-sm">{{ similar.name }}</span>
              <span class="text-xs ml-2">{{ similar.eventCount }} events</span>
            </div>
          </button>
        </div>
        <div class="flex gap-2 pt-2 border-t border-line">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            @click="confirmCreateArtist"
          >
            No, add "{{ pendingArtistName }}"
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            @click="cancelCreateArtist"
          >
            Cancel
          </UButton>
        </div>
      </div>
    </div>

    <!-- Artist List -->
    <div
      v-if="artists.length > 0"
      class="space-y-2"
    >
      <div
        v-for="(ea, index) in artists"
        :key="ea.id"
        class="flex items-center gap-2 p-2 bg-soft rounded-lg"
      >
        <!-- Order Buttons -->
        <div class="flex flex-col gap-0.5">
          <button
            type="button"
            class="inline-flex size-6 items-center justify-center rounded hover:bg-marker hover:text-on-marker disabled:pointer-events-none disabled:opacity-30"
            :disabled="index === 0 || saving"
            :aria-label="`Move ${ea.artist.name} up`"
            @click="moveArtist(ea.artistId, 'up')"
          >
            <UIcon
              name="i-heroicons-chevron-up"
              class="w-4 h-4"
            />
          </button>
          <button
            type="button"
            class="inline-flex size-6 items-center justify-center rounded hover:bg-marker hover:text-on-marker disabled:pointer-events-none disabled:opacity-30"
            :disabled="index === artists.length - 1 || saving"
            :aria-label="`Move ${ea.artist.name} down`"
            @click="moveArtist(ea.artistId, 'down')"
          >
            <UIcon
              name="i-heroicons-chevron-down"
              class="w-4 h-4"
            />
          </button>
        </div>

        <!-- Order Number -->
        <span class="w-5 text-sm text-mute text-center">
          {{ index + 1 }}
        </span>

        <!-- Artist Info -->
        <div class="flex-1 min-w-0">
          <!-- Editing Mode -->
          <div
            v-if="editingArtistId === ea.artistId"
            class="flex items-center gap-2"
          >
            <UInput
              v-model="editingName"
              size="xs"
              class="flex-1"
              @keyup="
                $event.key === 'Enter'
                  ? saveArtistName(ea.artistId)
                  : $event.key === 'Escape'
                    ? cancelEditingName()
                    : undefined
              "
            />
            <UButton
              size="xs"
              color="primary"
              icon="i-heroicons-check"
              :loading="saving"
              @click="saveArtistName(ea.artistId)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-heroicons-x-mark"
              @click="cancelEditingName"
            />
          </div>

          <!-- Display Mode -->
          <div
            v-else
            class="flex items-center gap-2"
          >
            <NuxtLink
              :to="`/artists/${ea.artist.slug}`"
              class="look-link look-on-soft truncate"
              @click.stop
            >
              {{ ea.artist.name }}
            </NuxtLink>
            <span
              v-if="index === 0 && artists.length > 1"
              class="text-xs text-mute"
            >
              headliner
            </span>
            <a
              v-if="ea.artist.spotifyId"
              :href="`https://open.spotify.com/artist/${ea.artist.spotifyId}`"
              target="_blank"
              class="inline-flex size-6 items-center justify-center rounded hover:bg-marker hover:text-on-marker"
              title="View on Spotify"
              :aria-label="`${ea.artist.name} on Spotify`"
              @click.stop
            >
              <UIcon
                name="i-heroicons-arrow-top-right-on-square"
                class="w-3 h-3"
              />
            </a>
            <NuxtLink
              :to="`/admin/spotify?search=${encodeURIComponent(ea.artist.name)}`"
              class="inline-flex size-6 items-center justify-center rounded hover:bg-marker hover:text-on-marker"
              title="Edit Spotify link"
              :aria-label="`Edit the Spotify link for ${ea.artist.name}`"
              @click.stop
            >
              <UIcon
                name="i-heroicons-musical-note"
                class="w-3 h-3"
              />
            </NuxtLink>
          </div>

          <!-- Spotify Status -->
          <div
            v-if="!editingArtistId && (ea.artist.spotifyId || ea.artist.spotifyMatchStatus)"
            class="text-xs text-mute"
          >
            {{ ea.artist.spotifyId ? (ea.artist.spotifyMatchStatus === 'VERIFIED' ? 'Verified on Spotify' : 'On Spotify') :
              ea.artist.spotifyMatchStatus === 'NO_MATCH' ? 'Not on Spotify' :
              ea.artist.spotifyMatchStatus === 'NEEDS_REVIEW' ? 'Needs review' :
              'Pending match' }}
          </div>
        </div>

        <!-- Action Buttons -->
        <div
          v-if="editingArtistId !== ea.artistId"
          class="flex items-center gap-1"
        >
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-pencil"
            title="Edit name"
            :aria-label="`Edit the name ${ea.artist.name}`"
            @click="startEditingName(ea)"
          />
          <NuxtLink
            :to="{ path: '/admin/artists', query: { q: ea.artist.name } }"
            class="inline-flex size-7 items-center justify-center rounded hover:bg-marker hover:text-on-marker"
            title="Manage artist"
            :aria-label="`Manage ${ea.artist.name}`"
          >
            <UIcon
              name="i-heroicons-cog-6-tooth"
              class="w-4 h-4"
            />
          </NuxtLink>
          <UButton
            size="xs"
            color="error"
            variant="ghost"
            icon="i-heroicons-trash"
            title="Remove from event"
            :aria-label="`Remove ${ea.artist.name} from this event`"
            :loading="removingId === ea.artistId"
            @click="removeArtist(ea.artistId)"
          />
        </div>
      </div>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="!showSearch"
      class="py-2 text-mute"
    >
      No artists linked to this event.
    </div>

    <!-- Add Artist Button -->
    <div
      v-if="!showSearch"
      class="pt-2"
    >
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-heroicons-plus"
        @click="showSearch = true;"
      >
        Add an artist
      </UButton>
    </div>
  </div>
</template>
