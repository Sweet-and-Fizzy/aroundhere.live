<script setup lang="ts">
import { askLink } from '~/lib/signInAction'

definePageMeta({
  middleware: ['auth'],
})

const route = useRoute()
const toast = useToast()
const slug = route.params.slug as string

const STATUSES = [
  { value: 'PENDING', label: 'Waiting for review', empty: 'Nothing is waiting for review.' },
  { value: 'APPROVED', label: 'Approved', empty: 'No events approved yet.' },
  { value: 'REJECTED', label: 'Rejected', empty: 'No events rejected.' },
]
const statusFilter = ref('PENDING')
const emptyText = computed(() => STATUSES.find(s => s.value === statusFilter.value)?.empty)
const actioningId = ref<string | null>(null)

// First fetch the venue to get its ID
const { data: venueData, error: venueError } = await useFetch(`/api/venues/${slug}`)

if (venueError.value) {
  throw createError({ statusCode: 404, message: 'Venue not found' })
}

const venue = computed(() => (venueData.value as any)?.venue)
const venueId = computed(() => venue.value?.id)

const { data: response, refresh } = await useFetch(() => `/api/venues/${venueId.value}/submissions`, {
  query: computed(() => ({ status: statusFilter.value })),
  watch: [statusFilter],
})

const copyLink = useCopyLink()
const config = useRuntimeConfig()
const addLink = computed(() => askLink(`${config.public.siteUrl}/venues/${slug}`, 'venue', 'add-venue'))

const submissions = computed(() => (response.value as any)?.items || [])

async function handleAction(eventId: string, action: 'approve' | 'reject') {
  actioningId.value = eventId
  try {
    await $fetch(`/api/venues/${venueId.value}/submissions/${eventId}`, {
      method: 'PATCH',
      body: { action },
    })
    toast.add({ title: action === 'approve' ? 'Event approved' : 'Event rejected', color: 'success' })
    refresh()
  } catch (error: any) {
    toast.add({ title: 'That didn\'t save', description: error.data?.message || 'Please try again.', color: 'error' })
  } finally {
    actioningId.value = null
  }
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

useSeoMeta({ title: () => `Events sent in for ${venue.value?.name || 'this venue'} - AroundHere.live` })
</script>

<template>
  <div class="mx-auto max-w-3xl py-4 text-ink sm:py-8">
    <h1 class="font-display text-3xl font-bold leading-tight sm:text-4xl">
      Events sent in for {{ venue?.name }}
    </h1>
    <p class="mt-2">
      <NuxtLink
        :to="`/venues/${slug}`"
        class="look-link"
      >Back to the venue</NuxtLink>
    </p>

    <div
      class="mt-6 flex flex-wrap gap-2"
      role="group"
      aria-label="Which events to show"
    >
      <UButton
        v-for="status in STATUSES"
        :key="status.value"
        color="neutral"
        :variant="statusFilter === status.value ? 'solid' : 'outline'"
        :aria-pressed="statusFilter === status.value"
        @click="statusFilter = status.value"
      >
        {{ status.label }}
      </UButton>
    </div>

    <p
      v-if="submissions.length === 0"
      class="mt-6 text-mute"
    >
      {{ emptyText }}
    </p>
    <ul
      v-else
      class="mt-6 divide-y divide-line border-y border-line"
    >
      <li
        v-for="submission in submissions"
        :key="submission.id"
        class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3"
      >
        <div class="min-w-0">
          <NuxtLink
            :to="`/events/${submission.slug}`"
            class="look-link"
          >{{ submission.title }}</NuxtLink>
          <p class="break-words text-sm text-mute">
            {{ formatDate(submission.startsAt) }}, sent in by {{ submission.submittedBy?.email || 'someone unknown' }}
          </p>
        </div>
        <div
          v-if="statusFilter === 'PENDING'"
          class="flex gap-2"
        >
          <UButton
            size="sm"
            :aria-label="`Approve ${submission.title}`"
            :loading="actioningId === submission.id"
            @click="handleAction(submission.id, 'approve')"
          >
            Approve
          </UButton>
          <UButton
            color="error"
            variant="outline"
            size="sm"
            :aria-label="`Reject ${submission.title}`"
            :loading="actioningId === submission.id"
            @click="handleAction(submission.id, 'reject')"
          >
            Reject
          </UButton>
        </div>
      </li>
    </ul>

    <section
      class="mt-10"
      aria-labelledby="ask-link-heading"
    >
      <h2
        id="ask-link-heading"
        class="font-display text-2xl font-bold"
      >
        Ask people to add {{ venue?.name }}
      </h2>
      <p class="mt-2">
        This link opens the venue's page and asks people to add it to their venues. You can put it on your website or in a post.
      </p>
      <UButton
        class="mt-4"
        color="neutral"
        variant="outline"
        @click="copyLink(addLink)"
      >
        Copy the link
      </UButton>
    </section>
  </div>
</template>
