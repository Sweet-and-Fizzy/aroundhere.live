<script setup lang="ts">
const { data, status, error, refresh } = useLazyFetch('/api/user/submissions', { server: false })

const submissions = computed(() => data.value?.items ?? [])

function formatDate(date: string) {
  return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const STATUS: Record<string, string> = {
  PENDING: 'Waiting for review',
  APPROVED: 'Published',
  REJECTED: 'Not accepted',
}
</script>

<template>
  <div>
    <p
      v-if="error"
      role="alert"
      class="text-danger"
    >
      The events you added didn't load. <button
        type="button"
        class="look-link"
        @click="refresh()"
      >
        Try again
      </button>
    </p>
    <div
      v-else-if="status !== 'success'"
      class="h-20 animate-pulse rounded-lg bg-soft motion-reduce:animate-none"
      aria-hidden="true"
    />
    <p v-else-if="submissions.length === 0">
      Nothing added yet. Know about an event we're missing?
      <NuxtLink
        to="/events/submit"
        class="look-link"
      >Submit an event</NuxtLink>
    </p>
    <ul
      v-else
      class="divide-y divide-line border-y border-line"
    >
      <li
        v-for="submission in submissions"
        :key="submission.id"
        class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3"
      >
        <div class="min-w-0">
          <NuxtLink
            v-if="submission.reviewStatus === 'APPROVED'"
            :to="`/events/${submission.slug}`"
            class="look-link"
          >{{ submission.title }}</NuxtLink>
          <span
            v-else
            class="font-semibold"
          >{{ submission.title }}</span>
          <p class="text-sm text-mute">
            {{ [formatDate(submission.startsAt), eventLocationName(submission)].filter(Boolean).join(', ') }}
          </p>
        </div>
        <div class="flex items-baseline gap-4 text-sm">
          <span>{{ STATUS[submission.reviewStatus] ?? submission.reviewStatus }}</span>
          <NuxtLink
            v-if="submission.reviewStatus !== 'REJECTED'"
            :to="`/events/submit?edit=${submission.id}`"
            class="look-link"
            :aria-label="`Edit ${submission.title}`"
          >Edit</NuxtLink>
        </div>
      </li>
    </ul>
  </div>
</template>
