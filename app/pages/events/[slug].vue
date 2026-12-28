<script setup lang="ts">
import { safeLink } from '~~/shared/utils/safeLink'
import { nextTick } from 'vue'
import type { Event } from '~/composables/useEvents'
import { DEFAULT_EVENT_DURATION_MS, eventIsOver, priceAndAge, sayTheSame, tidyDescription, wayBack, whenLine as whenParts } from '~/lib/eventPage'
import { canShowHeldListing } from '~/lib/heldListing'
import { typesetSize } from '~/lib/posterCard'

const route = useRoute()
const router = useRouter()

// Where the visitor came from on this site; the router's record of it exists
// only in the browser
const previousPath = ref<string | null>(null)
onMounted(() => {
  previousPath.value = router.options.history.state.back as string | null
})
const backLabel = computed(() => wayBack(previousPath.value, event.value))

// A poster that will not load is shown as the title set large instead
const posterFailed = ref(false)
const slug = route.params.slug as string

const { data: event, error, refresh: refreshEvent } = await useFetch(`/api/events/by-slug/${slug}`)
const { getGenreLabel, genreLabels } = useGenreLabels()
const { getEventTypeLabel, eventTypeLabels } = useEventTypeLabels()
const { formatTime, formatDate } = useEventTime()
const { user } = useUserSession()
const { attendance } = useEventAttendance()

// Local attendance counts from API response
const interestedCount = ref(0)
const goingCount = ref(0)

// Initialize attendance state from API response
watch(event, (e) => {
  if (e) {
    interestedCount.value = e.interestedCount ?? 0
    goingCount.value = e.goingCount ?? 0
    // Set user's attendance status in composable state
    if (e.userAttendanceStatus && e.id) {
      attendance.value = { ...attendance.value, [e.id]: e.userAttendanceStatus }
    }
  }
}, { immediate: true })

function onAttendanceUpdate(counts: { interestedCount: number; goingCount: number }) {
  interestedCount.value = counts.interestedCount
  goingCount.value = counts.goingCount
}

// Constants
const DESCRIPTION_THRESHOLD = 400
const CALENDAR_DESCRIPTION_MAX_LENGTH = 1000

// Inline editing for classification
const isEditing = ref(false)
const editEventType = ref<string | null>(null)
const editGenres = ref<string[]>([])
const saving = ref(false)

const canEdit = computed(() => {
  return user.value && (user.value.role === 'ADMIN' || user.value.role === 'MODERATOR')
})

const availableEventTypes = computed(() => {
  return Object.entries(eventTypeLabels).map(([value, label]) => ({
    value,
    label: label as string,
  }))
})

const availableGenres = computed(() => {
  return Object.entries(genreLabels).map(([value, label]) => ({
    value,
    label: label as string,
  }))
})

function startEditing() {
  editEventType.value = event.value?.eventType || null
  editGenres.value = [...(event.value?.canonicalGenres || [])]
  isEditing.value = true
  // The button that opened the form goes away, so move to the form
  nextTick(() => typeSelect.value?.focus())
}

// Back to the staff strip's edit button when the form closes
const editButton = ref<HTMLButtonElement | null>(null)
const typeSelect = ref<HTMLSelectElement | null>(null)
function closeEditing() {
  isEditing.value = false
  nextTick(() => editButton.value?.focus())
}

function cancelEditing() {
  closeEditing()
  editEventType.value = null
  editGenres.value = []
}

const toast = useToast()

async function saveEditing() {
  if (!event.value) return

  saving.value = true
  try {
    await $fetch(`/api/events/${event.value.id}/classification`, {
      method: 'PATCH',
      body: {
        eventType: editEventType.value,
        canonicalGenres: editGenres.value,
      },
    })

    // Update local event data
    event.value.eventType = editEventType.value as typeof event.value.eventType
    event.value.canonicalGenres = editGenres.value

    closeEditing()
    toast.add({
      title: 'Success',
      description: 'Event classification updated',
      color: 'success',
    })
  } catch (error: any) {
    toast.add({
      title: 'Error',
      description: error.data?.message || 'Failed to update event classification',
      color: 'error',
    })
  } finally {
    saving.value = false
  }
}

// Event report modal
const reportModalOpen = ref(false)

// Cancel/restore event
const cancelling = ref(false)

async function toggleCancelled() {
  if (!event.value) return

  const willCancel = !event.value.isCancelled
  const action = willCancel ? 'cancelled' : 'restored'

  cancelling.value = true
  try {
    await $fetch(`/api/events/${event.value.id}/cancel`, {
      method: 'PATCH',
      body: {
        isCancelled: willCancel,
      },
    })

    // Update local event data
    event.value.isCancelled = willCancel

    toast.add({
      title: 'Success',
      description: `Event ${action} successfully`,
      color: 'success',
    })
  } catch (error: any) {
    toast.add({
      title: 'Error',
      description: error.data?.message || `Failed to ${willCancel ? 'cancel' : 'restore'} event`,
      color: 'error',
    })
  } finally {
    cancelling.value = false
  }
}

// Put a held listing back in the public listings
// The fetched event is a shallow ref, so the page tracks the approval itself
const shownAgain = ref(false)
const isHeld = computed(() => !shownAgain.value && canShowHeldListing(user.value?.role, event.value?.reviewStatus))
const showingEvent = ref(false)

async function showHeldEvent() {
  if (!event.value) return

  showingEvent.value = true
  try {
    await $fetch(`/api/admin/submissions/${event.value.id}`, {
      method: 'PATCH',
      body: { action: 'approve' },
    })

    shownAgain.value = true

    toast.add({
      title: 'Success',
      description: 'This event is now shown publicly',
      color: 'success',
    })
  } catch (error: any) {
    toast.add({
      title: 'Error',
      description: error.data?.message || 'Failed to show event',
      color: 'error',
    })
  } finally {
    showingEvent.value = false
  }
}

// Calendar dropdown handlers
const openUrl = (url: string | null) => {
  if (url) {
    window.open(url, '_blank')
  }
}

const openGoogleCalendar = () => openUrl(googleCalendarUrl.value)
const openOutlookCalendar = () => openUrl(outlookCalendarUrl.value)
const downloadIcs = () => openUrl(icsUrl.value)

if (error.value) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Event not found',
  })
}

// Get timezone from event's venue region, or event's region, fallback to default
const eventTimezone = computed(() =>
  event.value?.venue?.region?.timezone ||
  event.value?.region?.timezone ||
  'America/New_York'
)

const formattedDate = computed(() => {
  if (!event.value?.startsAt) return ''
  return formatDate(event.value.startsAt, eventTimezone.value, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
})

const formattedTime = computed(() => {
  if (!event.value?.startsAt) return null
  if (event.value.startTimeUnknown) return 'Time not confirmed, check with the venue'
  return formatTime(event.value.startsAt, eventTimezone.value)
})

const doorsTime = computed(() => {
  if (!event.value?.doorsAt) return null
  return formatTime(event.value.doorsAt, eventTimezone.value)
})

const endTime = computed(() => {
  if (!event.value?.endsAt) return null
  return formatTime(event.value.endsAt, eventTimezone.value)
})

// Expandable description - start collapsed for both plain text and HTML
const descriptionExpanded = ref(false)

// Helper to strip HTML tags (cached to avoid repeated computation)
const descriptionTextContent = computed(() => {
  if (!sanitizedDescriptionHtml.value) return ''
  return sanitizedDescriptionHtml.value.replace(/<[^>]*>/g, '')
})

const hasLongDescription = computed(() => {
  // Check if HTML description exists and is long
  if (sanitizedDescriptionHtml.value) {
    return descriptionTextContent.value.length > DESCRIPTION_THRESHOLD
  }
  // For plain text descriptions
  if (event.value?.description) {
    return event.value.description.length > DESCRIPTION_THRESHOLD
  }
  return false
})

const truncatedDescription = computed(() => {
  if (!event.value?.description) return ''
  if (!hasLongDescription.value) return event.value.description
  return event.value.description.slice(0, DESCRIPTION_THRESHOLD) + '...'
})

// The venue's markup is shown cut short until Read more. The plain text copy
// often runs its paragraphs together, so it is only for events without markup
const descriptionClamped = computed(() => hasLongDescription.value && !descriptionExpanded.value)

// Collect all artist reviews from event artists
const artistReviews = computed(() => {
  if (!event.value?.eventArtists) return []
  const reviews: Array<{
    artistName: string
    review: {
      id: string
      title: string
      url: string
      excerpt: string | null
      publishedAt: string | null
      source: { name: string; slug: string }
    }
  }> = []

  for (const ea of event.value.eventArtists) {
    if (ea.artist.artistReviews?.length) {
      for (const ar of ea.artist.artistReviews) {
        reviews.push({
          artistName: ea.artist.name,
          review: ar.review,
        })
      }
    }
  }
  return reviews
})

// Build venue location string (reusable for maps and calendar)
const venueLocationParts = computed(() => {
  if (!event.value?.venue) return []
  const parts: string[] = []
  if (event.value.venue.name) parts.push(event.value.venue.name)
  if (event.value.venue.address) parts.push(event.value.venue.address)
  if (event.value.venue.city) parts.push(event.value.venue.city)
  if (event.value.venue.state || event.value.venue.postalCode) {
    parts.push([event.value.venue.state, event.value.venue.postalCode].filter(Boolean).join(' '))
  }
  return parts
})

const venueLocationString = computed(() => venueLocationParts.value.join(', '))

// ICS calendar file URL, for an event the download serves
const icsUrl = computed(() => {
  if (!event.value?.slug || !event.value.calendarFile) return ''
  return `/api/events/by-slug/${event.value.slug}/ical`
})

// The event's date as YYYY-MM-DD, for all-day entries when the time isn't known
const calendarDay = computed(() =>
  event.value ? new Date(event.value.startsAt).toLocaleDateString('en-CA', { timeZone: eventTimezone.value }) : ''
)

// Google Calendar URL (opens directly in Google Calendar)
const googleCalendarUrl = computed(() => {
  if (!event.value) return ''
  const params = new URLSearchParams()
  params.set('action', 'TEMPLATE')
  params.set('text', event.value.title)

  if (event.value.startsAt) {
    const startDate = new Date(event.value.startsAt)
    const endDate = event.value.endsAt ? new Date(event.value.endsAt) : new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS)

    // Format: YYYYMMDDTHHMMSS
    const formatDate = (date: Date) => {
      const year = date.getUTCFullYear()
      const month = String(date.getUTCMonth() + 1).padStart(2, '0')
      const day = String(date.getUTCDate()).padStart(2, '0')
      const hours = String(date.getUTCHours()).padStart(2, '0')
      const minutes = String(date.getUTCMinutes()).padStart(2, '0')
      const seconds = String(date.getUTCSeconds()).padStart(2, '0')
      return `${year}${month}${day}T${hours}${minutes}${seconds}Z`
    }

    const day = calendarDay.value.replaceAll('-', '')
    params.set('dates', event.value.startTimeUnknown ? `${day}/${day}` : `${formatDate(startDate)}/${formatDate(endDate)}`)
  }

  // Use shared location string
  if (venueLocationString.value) {
    params.set('location', venueLocationString.value)
  }

  if (event.value.description) {
    params.set('details', event.value.description.substring(0, CALENDAR_DESCRIPTION_MAX_LENGTH))
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`
})

// Outlook Calendar URL (opens directly in Outlook web)
const outlookCalendarUrl = computed(() => {
  if (!event.value) return ''
  const params = new URLSearchParams()

  params.set('subject', event.value.title)

  if (event.value.startsAt) {
    const startDate = new Date(event.value.startsAt)
    const endDate = event.value.endsAt ? new Date(event.value.endsAt) : new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS)
    if (event.value.startTimeUnknown) {
      params.set('startdt', calendarDay.value)
      params.set('allday', 'true')
    } else {
      params.set('startdt', startDate.toISOString())
      params.set('enddt', endDate.toISOString())
    }
  }

  // Use shared location string
  if (venueLocationString.value) {
    params.set('location', venueLocationString.value)
  }

  if (event.value.description) {
    params.set('body', event.value.description.substring(0, CALENDAR_DESCRIPTION_MAX_LENGTH))
  }

  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`
})

const config = useRuntimeConfig()

// Sanitize HTML to remove self-referencing iframes
const sanitizedDescriptionHtml = computed(() => {
  if (!event.value?.descriptionHtml) return null
  const domain = config.public.siteUrl?.replace(/^https?:\/\//, '') || 'aroundhere.live'
  // Remove iframes that embed our own site
  return tidyDescription(event.value.descriptionHtml
    .replace(new RegExp(`<iframe[^>]*src=["'][^"']*${domain}[^"']*["'][^>]*>.*?</iframe>`, 'gi'), '')
    .replace(new RegExp(`<iframe[^>]*src=["'][^"']*${domain}[^"']*["'][^>]*/?>`, 'gi'), '')
    .replace(new RegExp(`<iframe[^>]*src=["'][^"']*localhost[^"']*["'][^>]*>.*?</iframe>`, 'gi'), '')
    .replace(new RegExp(`<iframe[^>]*src=["'][^"']*localhost[^"']*["'][^>]*/?>`, 'gi'), ''))
})

// Four related events, under "You might also like"
const relatedLimit = 4
const { data: relatedEvents } = await useFetch(() => `/api/events/${event.value?.id}/related?limit=${relatedLimit}`, {
  // Only fetch if we have an event
  immediate: !!event.value?.id,
})

// "Saturday, December 26, 2026, 8:00 PM to 11:00 PM, doors 7:00 PM"
const whenLine = computed(() => {
  const e = event.value
  const tz = eventTimezone.value
  const dayOf = (d: string | Date) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz })
  const otherDay = e?.endsAt && e.startsAt && dayOf(e.endsAt) !== dayOf(e.startsAt)
  return whenParts({
    date: formattedDate.value,
    time: formattedTime.value,
    timeUnknown: !!e?.startTimeUnknown,
    end: endTime.value,
    endDate: otherDay ? formatDate(e.endsAt!, tz, { weekday: 'long', month: 'long', day: 'numeric' }) : null,
    doors: doorsTime.value,
  })
})

// Where the visitor can read more: the site the details came from
const sourceLink = computed(() => safeLink(event.value?.sourceUrl))
const ticketLink = computed(() => safeLink(event.value?.ticketUrl))
const sourceHost = computed(() => {
  if (!sourceLink.value) return ''
  try {
    return new URL(sourceLink.value).hostname.replace(/^www\./, '')
  }
  catch {
    return ''
  }
})

const priceLine = computed(() => priceAndAge(event.value?.coverCharge, event.value?.ageRestriction))

const attendanceLine = computed(() => [
  interestedCount.value > 0 ? `${interestedCount.value} interested` : '',
  goingCount.value > 0 ? `${goingCount.value} going` : '',
].filter(Boolean).join(', '))

function pressLine(ar: { artistName: string, review: { publishedAt: string | null, source: { name: string } } }) {
  const parts = [ar.review.source.name]
  if (ar.review.publishedAt) {
    parts.push(new Date(ar.review.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))
  }
  return `${parts.join(', ')}, about ${ar.artistName}`
}

async function share() {
  const url = canonicalUrl.value
  if (navigator.share) {
    // Closing the share sheet rejects, which is not a failure
    await navigator.share({ title: event.value?.title, url }).catch(() => {})
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ title: 'Link copied', color: 'success' })
  }
  catch {
    toast.add({ title: 'Could not copy the link', description: url, color: 'error' })
  }
}

// Build a clean description for SEO - prefer summary, then description
const seoDescription = computed(() => {
  if (!event.value) return ''
  // Use summary if available (AI-generated concise version)
  if (event.value.summary) return event.value.summary.slice(0, 160)
  // Fall back to description
  if (event.value.description) return event.value.description.slice(0, 160)
  // Last resort: generate from title/venue/date
  const venue = event.value.venue?.name || ''
  const date = formattedDate.value
  return `${event.value.title} at ${venue} on ${date}`
})

// Canonical URL for this event
const canonicalUrl = computed(() => {
  return `${config.public.siteUrl}/events/${event.value?.slug}`
})

useSeoMeta({
  title: () => event.value?.title ? `${event.value.title} - AroundHere.live` : 'Event Details',
  description: () => seoDescription.value,
  // Open Graph
  ogTitle: () => event.value?.title,
  ogDescription: () => seoDescription.value,
  ogImage: () => event.value?.imageUrl || `${config.public.siteUrl}/og-image.png?v=2`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  ogUrl: () => canonicalUrl.value,
  ogType: 'website',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: () => event.value?.title,
  twitterDescription: () => seoDescription.value,
  twitterImage: () => event.value?.imageUrl || `${config.public.siteUrl}/og-image.png?v=2`,
})

// Add canonical link
useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})

// JSON-LD structured data for events
useHead({
  script: [
    {
      type: 'application/ld+json',
      innerHTML: computed(() => {
        if (!event.value) return '{}'
        const e = event.value
        const jsonLd: Record<string, unknown> = {
          '@context': 'https://schema.org',
          '@type': e.isMusic ? 'MusicEvent' : 'Event',
          name: e.title,
          startDate: e.startTimeUnknown ? calendarDay.value : e.startsAt,
          endDate: e.endsAt || undefined,
          doorTime: e.doorsAt || undefined,
          url: canonicalUrl.value,
          image: e.imageUrl || undefined,
          description: e.description || e.summary || undefined,
          eventStatus: e.isCancelled ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
        }

        // Add event attendance mode - all events are in-person
        jsonLd.eventAttendanceMode = 'https://schema.org/OfflineEventAttendanceMode'

        // Add venue/location
        if (e.venue) {
          const location: Record<string, unknown> = {
            '@type': 'Place',
            name: e.venue.name,
          }

          if (e.venue.address || e.venue.city || e.venue.state || e.venue.postalCode) {
            location.address = {
              '@type': 'PostalAddress',
              streetAddress: e.venue.address || undefined,
              addressLocality: e.venue.city || undefined,
              addressRegion: e.venue.state || undefined,
              postalCode: e.venue.postalCode || undefined,
            }
          }

          if (e.venue.latitude && e.venue.longitude) {
            location.geo = {
              '@type': 'GeoCoordinates',
              latitude: e.venue.latitude,
              longitude: e.venue.longitude,
            }
          }

          jsonLd.location = location
        }

        // Add ticket/offer information
        if (ticketLink.value || e.coverCharge) {
          const offer: Record<string, unknown> = {
            '@type': 'Offer',
            availability: 'https://schema.org/InStock',
          }

          if (ticketLink.value) {
            offer.url = ticketLink.value
          }

          if (e.coverCharge) {
            offer.price = e.coverCharge
            offer.priceCurrency = 'USD'
          }

          jsonLd.offers = offer
        }

        // Add performers/artists
        if (e.eventArtists?.length) {
          jsonLd.performer = e.eventArtists.map((ea: { artist: { name: string } }) => ({
            '@type': e.isMusic === false ? 'PerformingGroup' : 'MusicGroup',
            name: ea.artist.name,
          }))
        }

        // Add organizer if source is available
        if (e.source) {
          jsonLd.organizer = {
            '@type': 'Organization',
            name: e.source.name,
            url: sourceLink.value,
          }
        }

        return JSON.stringify(jsonLd)
      }),
    },
  ],
})
</script>

<template>
  <div class="max-w-6xl mx-auto">
    <div v-if="event">
      <!-- Staff tools, kept out of the way of what visitors read -->
      <div
        v-if="canEdit"
        class="look-on-soft mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md bg-soft px-4 py-2 text-sm"
      >
        <span class="text-mute">Staff</span>
        <button
          ref="editButton"
          type="button"
          class="look-link"
          :aria-expanded="isEditing"
          aria-controls="edit-classification"
          @click="isEditing ? cancelEditing() : startEditing()"
        >
          Edit type and genres
        </button>
        <a
          href="#lineup"
          class="look-link"
        >Edit lineup</a>
        <button
          type="button"
          :class="event.isCancelled ? 'look-link' : 'look-link look-link-danger'"
          :disabled="cancelling"
          :aria-busy="cancelling"
          @click="toggleCancelled"
        >
          {{ cancelling ? 'Saving…' : event.isCancelled ? 'Restore this event' : 'Mark as cancelled' }}
        </button>
      </div>

      <LinkActionPrompt
        v-if="!event.isCancelled && !eventIsOver(event.startsAt, event.endsAt)"
        page="event"
        :item="{ id: event.id, name: event.title, slug: event.slug }"
      />

      <p class="mb-6 text-sm">
        <button
          v-if="backLabel"
          type="button"
          class="look-link"
          @click="router.back()"
        >
          {{ backLabel }}
        </button>
        <NuxtLink
          v-else
          to="/"
          class="look-link"
        >
          All events
        </NuxtLink>
      </p>

      <div class="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
        <!-- The poster, and what kind of event it is -->
        <div class="lg:sticky lg:top-6 lg:self-start">
          <div
            v-if="event.imageUrl && !posterFailed"
            class="look-poster look-poster-whole"
          >
            <img
              :src="event.imageUrl"
              :alt="`Poster for ${event.title}`"
              @error="posterFailed = true"
            >
          </div>
          <div
            v-else
            class="look-typeset rounded-lg"
            aria-hidden="true"
          >
            <span
              class="look-typeset-title"
              :class="typesetSize(event.title)"
            >{{ event.title }}</span>
          </div>

          <p
            v-if="event.eventType || event.canonicalGenres?.length"
            class="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm"
          >
            <NuxtLink
              v-if="event.eventType"
              :to="{ path: '/', query: { types: event.eventType } }"
              class="look-link"
            >
              {{ getEventTypeLabel(event.eventType) }}
            </NuxtLink>
            <NuxtLink
              v-for="genre in event.canonicalGenres"
              :key="genre"
              :to="{ path: '/', query: { genres: genre } }"
              class="look-link"
            >
              {{ getGenreLabel(genre) }}
            </NuxtLink>
          </p>
        </div>

        <!-- What, when, where -->
        <div class="min-w-0 space-y-6">
          <!-- Staff: edit the type and genres -->
          <div
            v-if="isEditing"
            id="edit-classification"
            class="space-y-3 rounded-md border border-line p-3"
          >
            <div>
              <label
                for="edit-event-type"
                class="mb-1 block text-sm font-semibold text-ink"
              >Type</label>
              <select
                id="edit-event-type"
                ref="typeSelect"
                v-model="editEventType"
                class="w-full rounded-md border border-line bg-paper px-3 py-2 text-sm text-ink"
              >
                <option :value="null">
                  (None)
                </option>
                <option
                  v-for="type in availableEventTypes"
                  :key="type.value"
                  :value="type.value"
                >
                  {{ type.label }}
                </option>
              </select>
            </div>
            <fieldset>
              <legend class="mb-1 text-sm font-semibold text-ink">
                Genres
              </legend>
              <div class="flex flex-wrap gap-x-4 gap-y-1">
                <label
                  v-for="genre in availableGenres"
                  :key="genre.value"
                  class="inline-flex items-center gap-1.5 text-sm text-ink"
                >
                  <input
                    v-model="editGenres"
                    type="checkbox"
                    :value="genre.value"
                  >
                  {{ genre.label }}
                </label>
              </div>
            </fieldset>
            <div class="flex gap-2">
              <UButton
                color="neutral"
                :loading="saving"
                @click="saveEditing"
              >
                Save
              </UButton>
              <UButton
                color="neutral"
                variant="outline"
                :disabled="saving"
                @click="cancelEditing"
              >
                Cancel
              </UButton>
            </div>
          </div>
          <div
            v-if="event.reviewStatus === 'PENDING' && event.submittedById"
            class="look-on-soft rounded-md bg-soft px-4 py-3 text-sm text-ink"
          >
            This event is waiting for review and is not shown to others yet.
          </div>
          <div
            v-if="isHeld"
            class="look-on-soft flex flex-wrap items-center justify-between gap-2 rounded-md bg-soft px-4 py-3 text-sm text-ink"
          >
            <p>This listing is held for review and is not shown publicly.</p>
            <UButton
              color="neutral"
              variant="outline"
              :loading="showingEvent"
              @click="showHeldEvent"
            >
              Show this event
            </UButton>
          </div>

          <div>
            <p
              v-if="event.isCancelled"
              class="mb-2 font-semibold text-danger"
            >
              Cancelled
            </p>
            <h1 class="font-display text-4xl font-bold leading-tight text-ink sm:text-5xl">
              {{ event.title }}
            </h1>
            <p class="mt-4 text-lg text-ink">
              <time :datetime="event.startsAt">{{ whenLine }}</time>
            </p>
            <p
              v-if="event.venue"
              class="mt-1 text-lg"
            >
              <NuxtLink
                :to="`/venues/${event.venue.slug}`"
                class="look-link font-semibold"
              >
                {{ event.venue.name }}
              </NuxtLink><span
                v-if="event.venue.city"
                class="text-mute"
              >, {{ event.venue.city }}</span>
            </p>
            <p
              v-else-if="event.locationName"
              class="mt-1 text-lg text-ink"
            >
              <span class="font-semibold">{{ event.locationName }}</span><span
                v-if="event.locationAddress || event.locationCity"
                class="text-mute"
              >, {{ event.locationAddress || [event.locationCity, event.locationState].filter(Boolean).join(', ') }}</span>
              <a
                v-if="event.locationLat && event.locationLng"
                :href="`https://www.google.com/maps/search/?api=1&query=${event.locationLat},${event.locationLng}`"
                target="_blank"
                rel="noopener noreferrer"
                class="look-link ml-3 text-base"
              >Map</a>
            </p>
            <p
              v-if="priceLine"
              class="mt-1 text-lg text-ink"
            >
              {{ priceLine }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <template v-if="!event.isCancelled">
              <UButton
                v-if="ticketLink"
                :to="ticketLink"
                target="_blank"
                rel="noopener noreferrer"
                color="neutral"
                size="lg"
                external
              >
                Tickets
              </UButton>
              <EventAttendanceButtons
                :event-id="event.id"
                :event-name="event.title"
                @update="onAttendanceUpdate"
              />
              <UDropdownMenu
                v-if="icsUrl || googleCalendarUrl || outlookCalendarUrl"
                :items="[[
                  { label: 'Google Calendar', onSelect: openGoogleCalendar },
                  { label: 'Outlook Calendar', onSelect: openOutlookCalendar },
                  ...(icsUrl ? [{ label: 'Download for other calendars', onSelect: downloadIcs }] : [])
                ]]"
              >
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="lg"
                  icon="i-heroicons-calendar-days"
                  aria-label="Add to calendar"
                />
              </UDropdownMenu>
            </template>
            <UButton
              color="neutral"
              variant="ghost"
              size="lg"
              icon="i-heroicons-share"
              aria-label="Share"
              @click="share"
            />
          </div>
          <p
            v-if="interestedCount > 0 || goingCount > 0"
            class="-mt-3 text-sm text-mute"
          >
            {{ attendanceLine }}
          </p>

          <p
            v-if="event.summary && !sayTheSame(event.summary, event.description || sanitizedDescriptionHtml)"
            class="text-lg leading-relaxed text-ink"
          >
            {{ event.summary }}
          </p>

          <div
            v-if="sanitizedDescriptionHtml || event.description"
            class="text-ink"
          >
            <!-- eslint-disable vue/no-v-html -->
            <!-- Tabbing to a link in the hidden part opens the rest -->
            <div
              v-if="sanitizedDescriptionHtml"
              id="event-description"
              class="prose max-w-none text-ink"
              :class="{ 'description-clamped': descriptionClamped }"
              @focusin="descriptionExpanded = true"
            >
              <div
                class="html-content-container"
                v-html="sanitizedDescriptionHtml"
              />
            </div>
            <!-- eslint-enable vue/no-v-html -->
            <div
              v-else
              class="whitespace-pre-line leading-relaxed"
            >
              {{ descriptionExpanded ? event.description : truncatedDescription }}
            </div>
            <button
              v-if="hasLongDescription"
              type="button"
              class="look-link mt-2 font-semibold"
              :aria-expanded="descriptionExpanded"
              :aria-controls="sanitizedDescriptionHtml ? 'event-description' : undefined"
              @click="descriptionExpanded = !descriptionExpanded"
            >
              {{ descriptionExpanded ? 'Show less' : 'Read more' }}
            </button>
          </div>

          <div
            v-if="event.eventArtists?.length || canEdit"
            id="lineup"
          >
            <EventArtistEditor
              v-if="canEdit"
              :event-id="event.id"
              :initial-artists="event.eventArtists || []"
              @updated="refreshEvent"
            />
            <ul
              v-else
              class="border-t border-line"
              aria-label="Lineup"
            >
              <li
                v-for="(ea, index) in event.eventArtists"
                :key="ea.artist.id"
                class="flex items-center justify-between gap-3 border-b border-line py-3"
              >
                <span class="flex min-w-0 items-baseline gap-4">
                  <NuxtLink
                    :to="`/artists/${ea.artist.slug}`"
                    class="look-link truncate"
                    :class="index === 0 && event.eventArtists.length > 1 ? 'text-lg font-bold' : 'font-semibold'"
                  >
                    {{ ea.artist.name }}
                  </NuxtLink>
                  <a
                    v-if="ea.artist.spotifyId && ['AUTO_MATCHED', 'VERIFIED'].includes(ea.artist.spotifyMatchStatus)"
                    :href="`https://open.spotify.com/artist/${ea.artist.spotifyId}`"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="look-link shrink-0 text-sm"
                    :aria-label="`Listen to ${ea.artist.name} on Spotify`"
                  >Listen</a>
                </span>
                <FavoriteButton
                  :id="ea.artist.id"
                  type="artist"
                  :name="ea.artist.name"
                  :slug="ea.artist.slug"
                  labelled
                />
              </li>
            </ul>
          </div>

          <div
            v-if="artistReviews.length"
            class="space-y-4"
          >
            <h2 class="font-display text-xl font-bold text-ink">
              Press
            </h2>
            <div
              v-for="ar in artistReviews"
              :key="ar.review.id"
            >
              <a
                :href="ar.review.url"
                target="_blank"
                rel="noopener noreferrer"
                class="look-link font-semibold"
              >{{ ar.review.title }}</a>
              <p
                v-if="ar.review.excerpt"
                class="mt-1 line-clamp-3 text-sm text-ink"
              >
                “{{ ar.review.excerpt }}”
              </p>
              <p class="mt-1 text-sm text-mute">
                {{ pressLine(ar) }}
              </p>
            </div>
          </div>

          <p class="text-sm text-mute">
            <template v-if="sourceHost">
              Details from <a
                :href="sourceLink"
                target="_blank"
                rel="noopener noreferrer"
                class="look-link"
              >{{ sourceHost }}</a>.
            </template>
            <button
              type="button"
              class="look-link"
              @click="reportModalOpen = true"
            >
              Report a problem
            </button>
          </p>
        </div>
      </div>

      <section
        v-if="relatedEvents?.events?.length"
        class="mt-16 border-t border-line pt-8"
        aria-labelledby="related-heading"
      >
        <h2
          id="related-heading"
          class="mb-6 font-display text-2xl font-bold text-ink"
        >
          You might also like
        </h2>
        <div class="grid grid-cols-2 gap-6 lg:grid-cols-4">
          <PosterCard
            v-for="related in relatedEvents.events"
            :key="related.id"
            :event="related as unknown as Event"
            :heading-level="3"
            with-day
          />
        </div>
      </section>
    </div>

    <ReportProblemDialog
      v-if="event"
      :id="event.id"
      v-model:open="reportModalOpen"
      kind="event"
      :name="event.title"
    />
  </div>
</template>

<style scoped>
/* Isolate HTML content to prevent layout breaking */
.html-content-container {
  position: relative;
  contain: layout style paint;
  display: block;
  /* Wide content scrolls sideways instead of being cut off */
  overflow-x: auto;
  isolation: isolate;
}

/* Reset Squarespace-specific styles that might break layout */
.html-content-container :deep(.sqs-layout),
.html-content-container :deep(.sqs-block),
.html-content-container :deep(.row),
.html-content-container :deep(.col) {
  position: static !important;
  display: block !important;
  width: auto !important;
  max-width: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  float: none !important;
  clear: both !important;
}

/* Prevent absolute positioning from escaping */
.html-content-container :deep(*[style*="position: absolute"]),
.html-content-container :deep(*[style*="position:absolute"]) {
  position: relative !important;
}

/* Fix Squarespace aspect ratio hack that causes extra whitespace */
.html-content-container :deep(.has-aspect-ratio),
.html-content-container :deep([style*="padding-bottom"]) {
  padding-bottom: 0 !important;
  height: auto !important;
}

.html-content-container :deep(.sqs-image-shape-container-element) {
  position: static !important;
  padding-bottom: 0 !important;
}

.html-content-container :deep(.image-block-wrapper) {
  position: static !important;
}

.html-content-container :deep(figure img) {
  position: static !important;
  height: auto !important;
  max-height: 24rem;
}

/* Styles for rich HTML content - using native CSS for Tailwind v4 compatibility */
.prose :deep(figure) {
  margin-top: 1rem;
  margin-bottom: 1rem;
}

.prose :deep(figure img) {
  width: 100%;
  border-radius: 0.5rem;
  box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  max-height: 24rem;
  object-fit: cover;
}

.prose :deep(figcaption) {
  font-size: 0.875rem;
  color: var(--look-mute);
  margin-top: 0.5rem;
  text-align: center;
  font-weight: 500;
}

.prose :deep(.video-embed) {
  margin-top: 1rem;
  margin-bottom: 1rem;
  border-radius: 0.5rem;
  overflow: hidden;
  box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
}

.prose :deep(.video-embed iframe) {
  width: 100%;
  aspect-ratio: 16 / 9;
}

.prose :deep(a) {
  color: var(--look-ink);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: var(--look-link);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  text-decoration-skip-ink: none;
}

.prose :deep(a:hover) {
  text-decoration-color: var(--look-ink);
}

.prose :deep(p) {
  margin: 0 0 0.75em;
  color: var(--look-ink);
}

/* Headings and lists from the venue sit at the same gap as paragraphs */
.prose :deep(:is(h1, h2, h3, h4, h5, h6, ul, ol, blockquote)) {
  margin: 0 0 0.75em;
}

/* Some venues set each paragraph as a plain block */
.html-content-container > :deep(div) {
  margin-bottom: 0.75em;
}

/* Cut short to about five lines, as the plain text was, fading out, with pictures left for Read more */
.description-clamped {
  max-height: 7.5rem;
  overflow: hidden;
  mask-image: linear-gradient(to bottom, #000 60%, transparent);
}

.description-clamped :deep(:is(figure, img, iframe, video, .video-embed)) {
  display: none;
}

/* The venue's own markup takes the page's colours, in light and dark */
.prose {
  --tw-prose-body: var(--look-ink);
  --tw-prose-headings: var(--look-ink);
  --tw-prose-bold: var(--look-ink);
  --tw-prose-links: var(--look-ink);
  --tw-prose-bullets: var(--look-mute);
  --tw-prose-counters: var(--look-mute);
  --tw-prose-quotes: var(--look-ink);
  --tw-prose-quote-borders: var(--look-line);
  --tw-prose-captions: var(--look-mute);
  --tw-prose-hr: var(--look-line);
  --tw-prose-code: var(--look-ink);
  --tw-prose-pre-code: var(--look-ink);
  --tw-prose-pre-bg: var(--look-soft);
  --tw-prose-th-borders: var(--look-line);
  --tw-prose-td-borders: var(--look-line);
}

.prose :deep(strong) {
  font-weight: 600;
}
</style>
