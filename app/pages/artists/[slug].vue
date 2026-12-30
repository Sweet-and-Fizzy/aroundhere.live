<script setup lang="ts">
import type { Event } from '~/composables/useEvents'
import { askLink } from '~/lib/signInAction'
import { artistFacts, artistLinks, elsewhereLine, showsHeading, splitShowsByArea } from '~/lib/artistPage'

const route = useRoute()
const slug = route.params.slug as string

interface Artist {
  id: string
  name: string
  slug: string
  genres: string[]
  description?: string | null
  website?: string | null
  socialLinks?: Record<string, string> | null
  spotifyId?: string | null
  spotifyGenres?: string[]
  spotifyPhotoUrl?: string | null
  musicbrainzId?: string | null
  musicbrainzDescription?: string | null
  musicbrainzTags?: string[]
  artistReviews?: Array<{
    review: {
      id: string
      title: string
      url: string
      excerpt?: string | null
      publishedAt?: string | null
      source: { name: string; slug: string }
    }
  }>
}

type Show = Event & {
  venue?: Event['venue'] & { region?: { id: string; slug: string; name: string; timezone: string } | null }
}

interface ArtistResponse {
  artist: Artist
  upcomingEvents: Show[]
  pastEventsCount: number
  playsMusic: boolean
}

const { data, error } = await useFetch<ArtistResponse>(`/api/artists/by-slug/${slug}`)

if (error.value) {
  throw createError({
    statusCode: 404,
    message: 'Artist not found',
  })
}

const artist = computed(() => data.value?.artist)
const playsMusic = computed(() => data.value?.playsMusic ?? true)

// The visitor's area's shows, and the rest apart
const { current: area } = useArea()
const split = computed(() => splitShowsByArea(data.value?.upcomingEvents ?? [], area.value?.id ?? null))
const heading = computed(() => showsHeading(split.value.near.length, area.value?.name ?? null))
const elsewhereOpen = ref(false)

// Posters or a list, remembered across artist pages
const viewMode = ref<'card' | 'compact'>('card')
onMounted(() => {
  const saved = localStorage.getItem('artistEventViewMode')
  if (saved === 'compact' || saved === 'card') viewMode.value = saved
})
watch(viewMode, (mode) => {
  localStorage.setItem('artistEventViewMode', mode)
})

const config = useRuntimeConfig()
const { loggedIn, user } = useUserSession()

// Following. Signed out, the button signs in and comes back here with it done.
const { requestSignIn } = useSignInAction()
const { isArtistFavorited, toggleArtist } = useFavorites()
const togglingFollow = ref(false)
const following = computed(() => !!artist.value && loggedIn.value && isArtistFavorited(artist.value.id))
async function handleFollow() {
  const a = artist.value
  if (!a) return
  if (!loggedIn.value) {
    await requestSignIn({ kind: 'follow-artist', id: a.id, name: a.name, slug: a.slug })
    return
  }
  togglingFollow.value = true
  try {
    await toggleArtist({ id: a.id, name: a.name, slug: a.slug })
  } finally {
    togglingFollow.value = false
  }
}

const isStaff = computed(() => {
  const role = user.value?.role as string | undefined
  return loggedIn.value && (role === 'ADMIN' || role === 'MODERATOR')
})

// Where the details sit in the page, so they are read in the order they are
// seen. Phones until the width is known, which the server cannot know.
const wide = ref(false)
let wideQuery: ReturnType<typeof window.matchMedia> | undefined
function onWidth(e: { matches: boolean }) {
  wide.value = e.matches
}
onMounted(() => {
  wideQuery = window.matchMedia('(min-width: 64rem)')
  onWidth(wideQuery)
  wideQuery.addEventListener('change', onWidth)
})
onBeforeUnmount(() => wideQuery?.removeEventListener('change', onWidth))

// Genres from every source, as the old page combined them
const { getGenreLabel } = useGenreLabels()
const allGenres = computed(() => {
  const a = artist.value
  if (!a) return []
  return [
    ...(a.genres ?? []).map(g => getGenreLabel(g)),
    ...(a.spotifyGenres ?? []),
    ...(a.musicbrainzTags ?? []).slice(0, 5),
  ]
})
const facts = computed(() => artistFacts(allGenres.value))
const links = computed(() => artist.value
  ? artistLinks({ spotifyId: artist.value.spotifyId ?? null, website: artist.value.website ?? null, socialLinks: artist.value.socialLinks ?? null })
  : [])

// MusicBrainz's description if there is one, otherwise ours
const description = computed(() => artist.value?.musicbrainzDescription || artist.value?.description || '')

// A long description is cut to a few lines with "More"
const descriptionEl = ref<HTMLElement | null>(null)
const descriptionOpen = ref(false)
const descriptionCut = ref(false)
onMounted(() => {
  const el = descriptionEl.value
  if (el) descriptionCut.value = el.scrollHeight > el.clientHeight + 1
})

// The photo, until it fails to load. One that failed before the page came
// alive fired its error unheard, so it is checked once mounted.
const photo = ref(true)
const photoUrl = computed(() => (photo.value && artist.value?.spotifyPhotoUrl) || null)
const photoEl = ref<HTMLImageElement | null>(null)
onMounted(() => {
  const img = photoEl.value
  if (img?.complete && img.naturalWidth === 0) photo.value = false
})

const seoDescription = computed(() => {
  if (!artist.value) return ''
  const desc = description.value.slice(0, 160)
  if (desc) return desc
  if (!playsMusic.value) return `See upcoming events with ${artist.value.name}.`
  const genreText = allGenres.value.length > 0 ? `${allGenres.value.slice(0, 3).join(', ')} ` : ''
  return `${artist.value.name} - ${genreText}artist. See upcoming shows, listen to tracks, and more.`
})

const canonicalUrl = computed(() => `${config.public.siteUrl}/artists/${artist.value?.slug}`)
const copyLink = useCopyLink()

useSeoMeta({
  title: () => `${artist.value?.name} - Artist`,
  description: () => seoDescription.value,
  ogTitle: () => `${artist.value?.name} - Artist`,
  ogDescription: () => seoDescription.value,
  ogUrl: () => canonicalUrl.value,
  ogType: 'profile',
  ogImage: () => artist.value?.spotifyPhotoUrl || `${config.public.siteUrl}/og-image.png?v=2`,
  // A photo is square, our own picture is wide
  twitterCard: () => artist.value?.spotifyPhotoUrl ? 'summary' : 'summary_large_image',
  twitterTitle: () => `${artist.value?.name} - Artist`,
  twitterDescription: () => seoDescription.value,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})

// JSON-LD structured data for artist
useHead({
  script: [
    {
      type: 'application/ld+json',
      innerHTML: computed(() => {
        if (!artist.value) return '{}'
        const a = artist.value
        const jsonLd: Record<string, unknown> = {
          '@context': 'https://schema.org',
          '@type': playsMusic.value ? 'MusicGroup' : 'PerformingGroup',
          name: a.name,
          url: canonicalUrl.value,
          description: description.value || undefined,
          genre: allGenres.value.length > 0 ? allGenres.value : undefined,
          image: a.spotifyPhotoUrl || undefined,
        }
        const sameAs: string[] = []
        if (a.website) sameAs.push(a.website)
        if (a.spotifyId) sameAs.push(`https://open.spotify.com/artist/${a.spotifyId}`)
        if (a.musicbrainzId) sameAs.push(`https://musicbrainz.org/artist/${a.musicbrainzId}`)
        if (a.socialLinks) {
          Object.values(a.socialLinks).forEach((url) => {
            if (url) sameAs.push(url)
          })
        }
        if (sameAs.length > 0) jsonLd.sameAs = sameAs
        return JSON.stringify(jsonLd)
      }),
    },
  ],
})
</script>

<template>
  <div
    v-if="artist"
    class="max-w-6xl mx-auto"
  >
    <!-- Only for people who can act on this artist -->
    <div
      v-if="isStaff"
      class="look-on-soft mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md bg-soft px-4 py-2 text-sm"
    >
      <span class="text-mute">Staff</span>
      <NuxtLink
        :to="`/admin/artists?q=${encodeURIComponent(artist.name)}`"
        class="look-link"
      >
        Edit
      </NuxtLink>
    </div>

    <LinkActionPrompt
      page="artist"
      :item="{ id: artist.id, name: artist.name, slug: artist.slug }"
    />

    <div
      class="artist-page"
      :class="{ 'no-picture': !photoUrl }"
    >
      <!-- Their photo from Spotify, with the credit Spotify asks for -->
      <figure
        v-if="photoUrl"
        class="artist-picture"
      >
        <div class="artist-picture-frame look-poster">
          <img
            ref="photoEl"
            :src="photoUrl"
            :alt="artist.name"
            @error="photo = false"
          >
        </div>
        <figcaption class="mt-2 text-sm text-mute">
          <a
            v-if="artist.spotifyId"
            :href="`https://open.spotify.com/artist/${artist.spotifyId}`"
            target="_blank"
            rel="noopener noreferrer"
            class="look-link font-normal"
          >Photo from Spotify</a>
          <template v-else>
            Photo from Spotify
          </template>
        </figcaption>
      </figure>

      <!-- Who they are and what to do -->
      <div class="artist-about min-w-0 space-y-6">
        <div>
          <h1 class="font-display text-4xl font-bold leading-tight text-ink sm:text-5xl">
            {{ artist.name }}
          </h1>
          <p
            v-if="facts"
            class="mt-3 text-lg text-ink"
          >
            {{ facts }}
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            color="neutral"
            :variant="following ? 'outline' : 'solid'"
            size="lg"
            :icon="following ? 'i-heroicons-check' : undefined"
            :loading="togglingFollow"
            :aria-pressed="following"
            @click="handleFollow"
          >
            {{ following ? 'Following' : 'Follow' }}
          </UButton>
          <UButton
            v-for="link in links"
            :key="link.label"
            :to="link.url"
            target="_blank"
            rel="noopener noreferrer"
            color="neutral"
            variant="outline"
            size="lg"
            external
          >
            {{ link.label }}
          </UButton>
        </div>

        <div v-if="description">
          <p
            id="artist-about-text"
            ref="descriptionEl"
            class="text-lg leading-relaxed text-ink whitespace-pre-line"
            :class="{ 'line-clamp-4': !descriptionOpen }"
          >
            {{ description }}
          </p>
          <button
            v-if="descriptionCut && !descriptionOpen"
            type="button"
            class="look-link mt-2"
            aria-controls="artist-about-text"
            aria-expanded="false"
            @click="descriptionOpen = true"
          >
            More
          </button>
        </div>
      </div>

      <!-- Songs, press and the email note: beside the photo on wide screens,
           after the shows on phones. Phones until the width is known. -->
      <ArtistDetails
        v-if="wide"
        class="artist-details"
        :artist-name="artist.name"
        :spotify-id="artist.spotifyId"
        :reviews="artist.artistReviews ?? []"
        :show-note="!following"
        :following="togglingFollow"
        @follow="handleFollow"
      />

      <!-- The shows, in the same rows as the home page -->
      <section
        class="artist-events"
        aria-labelledby="artist-events-heading"
      >
        <div class="mb-6 flex flex-wrap items-baseline gap-x-5 gap-y-3">
          <h2
            id="artist-events-heading"
            class="font-display text-2xl font-bold text-ink sm:text-3xl"
          >
            {{ heading }}
          </h2>
          <ViewModeSwitch
            v-if="split.near.length > 0"
            v-model="viewMode"
            class="inline-flex sm:ml-auto"
          />
        </div>

        <!-- One artist rarely plays twice a day, so posters go in a grid, each with its day -->
        <div
          v-if="split.near.length > 0 && viewMode === 'card'"
          class="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4"
        >
          <PosterCard
            v-for="e in split.near"
            :key="e.id"
            :event="e"
            :heading-level="3"
            with-day
          />
        </div>
        <EventList
          v-else-if="split.near.length > 0"
          :events="split.near"
          view-mode="compact"
          :day-heading-level="3"
        />

        <div
          v-if="split.elsewhere.length > 0"
          class="mt-8"
        >
          <button
            type="button"
            class="look-link"
            aria-controls="artist-elsewhere"
            :aria-expanded="elsewhereOpen"
            @click="elsewhereOpen = !elsewhereOpen"
          >
            {{ elsewhereLine(split.elsewhere.length) }}
          </button>
          <div
            v-show="elsewhereOpen"
            id="artist-elsewhere"
            class="mt-4"
          >
            <p class="mb-4 text-lg text-ink">
              In {{ split.elsewhereAreas.join(' and ') }}
            </p>
            <EventList
              :events="split.elsewhere"
              view-mode="compact"
              :day-heading-level="3"
            />
          </div>
        </div>
      </section>

      <ArtistDetails
        v-if="!wide"
        class="artist-details"
        :artist-name="artist.name"
        :spotify-id="artist.spotifyId"
        :reviews="artist.artistReviews ?? []"
        :show-note="!following"
        :following="togglingFollow"
        @follow="handleFollow"
      />
    </div>

    <!-- For the artist, not the visitor, so it is quiet and last -->
    <p class="mt-12 border-t border-line pt-6 text-sm text-mute">
      Are you {{ artist.name }}? <button
        type="button"
        class="look-link"
        @click="copyLink(askLink(canonicalUrl, 'artist', 'follow-artist'))"
      >
        Copy a link that asks people to follow you
      </button>
    </p>
  </div>
</template>

<style scoped>
/* Phones: who they are, their shows, then songs and press. Wide screens: the
   photo on the left, who they are and the details on the right, the shows
   across the page beneath, as on a venue page. */
.artist-page {
  display: grid;
  gap: 2rem;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "picture" "about" "events" "details";
}

.artist-picture { grid-area: picture; margin: 0; }
.artist-about { grid-area: about; }
.artist-details { grid-area: details; }
.artist-events { grid-area: events; }

/* Spotify's artist photos are square and fill the frame */
.artist-picture-frame {
  align-items: stretch;
}

.artist-picture-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* On phones the photo leaves the name in view */
@media (max-width: 1023px) {
  .artist-picture { max-width: 20rem; }
}

@media (min-width: 1024px) {
  .artist-page {
    column-gap: 3rem;
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    grid-template-rows: auto 1fr auto;
    grid-template-areas:
      "picture about"
      "picture details"
      "events events";
  }

  /* Without a photo, who they are and the details share the page's width */
  .artist-page.no-picture {
    grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    grid-template-rows: auto auto;
    grid-template-areas:
      "about details"
      "events events";
  }

  .artist-events { margin-top: 1rem; }

  /* Stays in view beside the details, and stops where they end */
  .artist-picture {
    position: sticky;
    top: 1.5rem;
    align-self: start;
  }
}
</style>
