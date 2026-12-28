<script setup lang="ts">
import type { Event } from '~/composables/useEvents'
import { cameFromVenues, directionsUrl, eventsHeading, homeListPath, venueFacts } from '~/lib/venuePage'

const route = useRoute()
const router = useRouter()

// "Back to venues" when the previous page was the venues page here, behaving
// like the browser's back button; the router's record of it exists only in
// the browser
const fromVenues = ref(false)
onMounted(() => {
  fromVenues.value = cameFromVenues(router.options.history.state.back as string | null)
})
const slug = route.params.slug as string

interface Venue {
  id: string
  name: string
  slug: string
  address?: string
  city?: string
  state?: string
  postalCode?: string
  website?: string
  phone?: string
  email?: string
  capacity?: number
  isActive: boolean
  venueType: string
  latitude?: number
  longitude?: number
  logoUrl?: string
  imageUrl?: string
  description?: string
  accessibilityInfo?: string
  region?: {
    id: string
    name: string
    slug: string
  }
}

const { data, error } = await useFetch<{ venue: Venue; events: Event[]; eventCount: number; calendarFeed?: boolean }>(`/api/venues/${slug}`)

if (error.value) {
  throw createError({
    statusCode: 404,
    message: 'Venue not found',
  })
}

const venue = computed(() => data.value?.venue)
const events = computed(() => data.value?.events ?? [])
const eventCount = computed(() => data.value?.eventCount ?? events.value.length)

// Posters or list: the same choice as the home page's, so it follows the visitor
const viewMode = ref<'card' | 'compact'>('card')
onMounted(() => {
  const saved = localStorage.getItem('eventViewMode')
  if (saved === 'compact' || saved === 'card') {
    viewMode.value = saved
  }
})
watch(viewMode, (newMode) => {
  localStorage.setItem('eventViewMode', newMode)
})

const config = useRuntimeConfig()

const { loggedIn, user } = useUserSession()

// Favorites. Signed out, the button signs in and comes back here with it done.
const { requestSignIn } = useSignInAction()
const { isVenueFavorited, toggleVenue } = useFavorites()
const togglingFavorite = ref(false)
const inMyVenues = computed(() => !!venue.value && loggedIn.value && isVenueFavorited(venue.value.id))
async function handleToggleFavorite() {
  if (!venue.value) return
  if (!loggedIn.value) {
    await requestSignIn({ kind: 'add-venue', id: venue.value.id, name: venue.value.name, slug: venue.value.slug })
    return
  }
  togglingFavorite.value = true
  try {
    await toggleVenue({ id: venue.value.id, name: venue.value.name, slug: venue.value.slug })
  } finally {
    togglingFavorite.value = false
  }
}

// Check if user is admin or moderator
const isAdminOrModerator = computed(() => {
  if (!loggedIn.value) return false
  const role = user.value?.role as string
  return role === 'ADMIN' || role === 'MODERATOR'
})

// Venue claim modal
const claimModalOpen = ref(false)
const reportOpen = ref(false)

// Check if user is a verified moderator of this venue
const isVenueModerator = ref(false)
// Known once asked, so its owner never sees "Claim it" while the answer is coming
const ownerChecked = ref(false)
onMounted(() => {
  if (loggedIn.value && venue.value) {
    $fetch('/api/user/moderated-venues').then((res: any) => {
      const items = res?.items || []
      isVenueModerator.value = items.some((v: any) => v.venueId === venue.value?.id)
    }).catch(() => {}).finally(() => {
      ownerChecked.value = true
    })
  }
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

const directions = computed(() => venue.value ? directionsUrl(venue.value) : null)
const facts = computed(() => venue.value ? venueFacts(venue.value) : '')

// Anyone signed in may claim a venue, except staff and its verified owner
const canClaim = computed(() => loggedIn.value && ownerChecked.value && !isAdminOrModerator.value && !isVenueModerator.value)

// The venue's picture, or its logo without one
const pictureUrl = computed(() => venue.value?.imageUrl || venue.value?.logoUrl || null)
const isLogo = computed(() => !venue.value?.imageUrl && !!venue.value?.logoUrl)
const picture = ref(true)
const pictureEl = ref<HTMLImageElement | null>(null)
// A picture that failed before the page came alive never reports it
onMounted(() => {
  const img = pictureEl.value
  if (img && img.complete && img.naturalWidth === 0) picture.value = false
})

const seoDescription = computed(() => {
  if (!venue.value) return ''
  const desc = venue.value.description?.slice(0, 160)
  if (desc) return desc
  const place = [venue.value.city, venue.value.state].filter(Boolean).join(', ')
  return `Upcoming events at ${venue.value.name}${place ? ` in ${place}` : ''}. Browse events and get tickets.`
})

const canonicalUrl = computed(() => {
  return `${config.public.siteUrl}/venues/${venue.value?.slug}`
})

useSeoMeta({
  title: () => `${venue.value?.name} - Live Events`,
  description: () => seoDescription.value,
  // Open Graph
  ogTitle: () => `${venue.value?.name} - Live Events`,
  ogDescription: () => seoDescription.value,
  ogImage: () => venue.value?.imageUrl || venue.value?.logoUrl || `${config.public.siteUrl}/og-image-venues.png?v=2`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  ogUrl: () => canonicalUrl.value,
  ogType: 'website',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: () => `${venue.value?.name} - Live Events`,
  twitterDescription: () => seoDescription.value,
  twitterImage: () => venue.value?.imageUrl || venue.value?.logoUrl || `${config.public.siteUrl}/og-image-venues.png?v=2`,
})

// Add canonical link
useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})

// JSON-LD structured data for venue
useHead({
  script: [
    {
      type: 'application/ld+json',
      innerHTML: computed(() => {
        if (!venue.value) return '{}'
        const v = venue.value
        const jsonLd: Record<string, unknown> = {
          '@context': 'https://schema.org',
          '@type': 'MusicVenue',
          name: v.name,
          url: canonicalUrl.value,
          image: v.imageUrl || v.logoUrl || undefined,
          description: v.description || undefined,
          telephone: v.phone || undefined,
          address: {
            '@type': 'PostalAddress',
            streetAddress: v.address || undefined,
            addressLocality: v.city || undefined,
            addressRegion: v.state || undefined,
            postalCode: v.postalCode || undefined,
          },
        }
        if (v.latitude && v.longitude) {
          jsonLd.geo = {
            '@type': 'GeoCoordinates',
            latitude: v.latitude,
            longitude: v.longitude,
          }
        }
        if (v.website) {
          jsonLd.sameAs = v.website
        }
        return JSON.stringify(jsonLd)
      }),
    },
  ],
})

</script>

<template>
  <div
    v-if="venue"
    class="max-w-6xl mx-auto"
  >
    <!-- Only for people who can act on this venue -->
    <div
      v-if="isVenueModerator || isAdminOrModerator"
      class="look-on-soft mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md bg-soft px-4 py-2 text-sm"
    >
      <NuxtLink
        v-if="isVenueModerator"
        :to="`/venues/${venue.slug}/moderate`"
        class="look-link"
      >
        Manage submissions
      </NuxtLink>
      <template v-if="isAdminOrModerator">
        <span class="text-mute">Staff</span>
        <NuxtLink
          :to="`/admin/venues/${venue.id}/edit`"
          class="look-link"
        >
          Edit
        </NuxtLink>
      </template>
    </div>

    <LinkActionPrompt
      page="venue"
      :item="{ id: venue.id, name: venue.name, slug: venue.slug }"
    />

    <p class="mb-6 text-sm">
      <button
        v-if="fromVenues"
        type="button"
        class="look-link"
        @click="router.back()"
      >
        Back to venues
      </button>
      <NuxtLink
        v-else
        to="/venues"
        class="look-link"
      >
        All venues
      </NuxtLink>
    </p>

    <div
      class="venue-page"
      :class="{ 'no-picture': !(pictureUrl && picture) }"
    >
      <!-- The venue's own picture, at its own shape -->
      <div
        v-if="pictureUrl && picture"
        class="venue-picture"
      >
        <div
          class="venue-picture-frame look-poster look-poster-whole"
          :class="{ 'is-logo': isLogo }"
        >
          <img
            ref="pictureEl"
            :src="pictureUrl"
            :alt="isLogo ? `${venue.name} logo` : venue.name"
            @error="picture = false"
          >
        </div>
      </div>

      <!-- Who it is and what to do -->
      <div class="venue-about min-w-0 space-y-6">
        <div>
          <h1 class="font-display text-4xl font-bold leading-tight text-ink sm:text-5xl">
            {{ venue.name }}
          </h1>
          <p class="mt-3 text-lg text-ink">
            {{ facts }}
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            color="neutral"
            :variant="inMyVenues ? 'outline' : 'solid'"
            size="lg"
            :icon="inMyVenues ? 'i-heroicons-check' : undefined"
            :loading="togglingFavorite"
            :aria-pressed="inMyVenues"
            @click="handleToggleFavorite"
          >
            {{ inMyVenues ? 'In my venues' : 'Add to my venues' }}
          </UButton>
          <UButton
            v-if="venue.website"
            :to="venue.website"
            target="_blank"
            rel="noopener noreferrer"
            color="neutral"
            variant="outline"
            size="lg"
            external
          >
            Website
          </UButton>
          <UButton
            v-if="directions"
            :to="directions"
            target="_blank"
            rel="noopener noreferrer"
            color="neutral"
            variant="outline"
            size="lg"
            external
          >
            Directions
          </UButton>
          <VenueCalendarLink
            v-if="data?.calendarFeed"
            :slug="venue.slug"
          />
        </div>

        <p
          v-if="venue.description"
          class="text-lg leading-relaxed text-ink whitespace-pre-line"
        >
          {{ venue.description }}
        </p>
      </div>

      <!-- What it is like to go. In the page where it is read in the order it
           is seen: beside the picture on wide screens, after the events on
           phones. Phones until the width is known, which the server cannot. -->
      <VenueDetails
        v-if="wide"
        class="venue-details"
        :venue="venue"
        :can-claim="canClaim"
        :show-note="!inMyVenues"
        :area-id="venue.region?.id"
        :adding="togglingFavorite"
        @add="handleToggleFavorite"
        @claim="claimModalOpen = true"
        @report="reportOpen = true"
      />
      <!-- The events, in the same rows as the home page -->
      <section
        class="venue-events"
        aria-labelledby="venue-events-heading"
      >
        <div class="mb-6 flex flex-wrap items-baseline gap-x-5 gap-y-3">
          <h2
            id="venue-events-heading"
            class="font-display text-2xl font-bold text-ink sm:text-3xl"
          >
            {{ eventsHeading(eventCount, venue.name) }}
          </h2>
          <template v-if="eventCount > 0">
            <!-- The events list knows only venues that are open -->
            <NuxtLink
              v-if="venue.isActive"
              :to="homeListPath(venue.slug)"
              class="look-link"
            >
              {{ eventCount > events.length ? `See all ${eventCount} on the events list` : 'See these on the events list' }}
            </NuxtLink>
            <ViewModeSwitch
              v-model="viewMode"
              class="inline-flex sm:ml-auto"
            />
          </template>
        </div>

        <!-- One venue rarely has two events a day, so posters go in a grid,
             each with its day, rather than a row per day -->
        <div
          v-if="eventCount > 0 && viewMode === 'card'"
          class="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4"
        >
          <PosterCard
            v-for="e in events"
            :key="e.id"
            :event="e"
            :heading-level="3"
            with-day
          />
        </div>
        <EventList
          v-else-if="eventCount > 0"
          :events="events"
          view-mode="compact"
          :hide-venue="true"
          :day-heading-level="3"
        />
      </section>

      <VenueDetails
        v-if="!wide"
        class="venue-details"
        :venue="venue"
        :can-claim="canClaim"
        :show-note="!inMyVenues"
        :area-id="venue.region?.id"
        :adding="togglingFavorite"
        @add="handleToggleFavorite"
        @claim="claimModalOpen = true"
        @report="reportOpen = true"
      />
    </div>

    <VenueClaimModal
      v-model:open="claimModalOpen"
      :venue-id="venue.id"
      :venue-name="venue.name"
    />
    <ReportProblemDialog
      :id="venue.id"
      v-model:open="reportOpen"
      kind="venue"
      :name="venue.name"
    />
  </div>
</template>

<style scoped>
/* Phones: what it is, its events, then the practical details. Wide screens:
   the picture on the left, what it is and the details on the right, the
   events across the page beneath. */
.venue-page {
  display: grid;
  gap: 2rem;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "picture" "about" "events" "details";
}

.venue-picture { grid-area: picture; }

/* The poster frame sits its picture at the foot; here it starts at the top */
.venue-picture-frame { align-items: flex-start; }

/* On phones the picture leaves the name in view */
.venue-picture-frame img { max-height: 20rem; }

/* A logo is a mark, not a photo: whole, on a tile in the header's dark,
   since venue logos are mostly drawn light for dark backgrounds (the old
   page showed them on its dark banner) */
.venue-picture-frame.is-logo {
  aspect-ratio: auto;
  justify-content: center;
  align-items: center;
  padding: 2rem;
  border-radius: 8px;
  background: var(--look-header);
}

.venue-picture-frame.is-logo img {
  max-height: 8rem;
  object-fit: contain;
  border-radius: 0;
}
.venue-about { grid-area: about; }
.venue-details { grid-area: details; }
.venue-events { grid-area: events; }

@media (min-width: 1024px) {
  .venue-page {
    column-gap: 3rem;
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    grid-template-rows: auto 1fr auto;
    grid-template-areas:
      "picture about"
      "picture details"
      "events events";
  }

  /* Without a picture, what it is and its details take the page's width */
  .venue-page.no-picture {
    grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    grid-template-rows: auto auto;
    grid-template-areas:
      "about details"
      "events events";
  }

  .venue-events {
    margin-top: 1rem;
  }

  /* Stays in view beside the details, as the event page's poster does, and
     stops where they end: its cell runs the height of the details */
  .venue-picture-frame {
    position: sticky;
    top: 1.5rem;
  }

  .venue-picture-frame img { max-height: 40rem; }

  .venue-picture-frame.is-logo img { max-height: 12rem; }
}
</style>
