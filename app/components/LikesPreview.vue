<script setup lang="ts">
// The coming week's picks for what the person likes, kept up to date as they
// change it. The page calls `refresh` after each change is saved.
import type { Event } from '~/composables/useEvents'
import { inDateOrder, likesPreview } from '~/lib/likesPreview'

const props = defineProps<{
  /** The person has said something they like */
  anyLikes: boolean
  /** Venues alone, which bring picks here but none in the email */
  onlyVenues: boolean
  /** The Wednesday email is on and reaches this account */
  getsEmail: boolean
}>()

type Pick = Event & { reasons: string[] }

// A plain string: working out this route's type overflows the type checker
const RECALCULATE: string = '/api/user/taste-profile'

const { value: picks, updating, failed, refresh } = likesPreview<Pick[]>(
  () => $fetch<unknown>(RECALCULATE, { method: 'POST' }),
  async () => {
    const { recommendations } = await $fetch('/api/user/recommendations', { query: { days: 7, limit: 10 } })
    return inDateOrder(recommendations as unknown as Pick[])
  },
)
defineExpose({ refresh })
onMounted(() => refresh(false))

const reasons = computed(() => Object.fromEntries((picks.value ?? []).filter(p => p.reasons.length > 0).map(p => [p.id, p.reasons])))
const shown = computed(() => props.anyLikes ? picks.value ?? [] : [])
</script>

<template>
  <section
    aria-labelledby="likes-preview"
    :aria-busy="updating"
  >
    <h2
      id="likes-preview"
      class="text-lg font-semibold leading-snug"
    >
      With these choices, this week you'd get
    </h2>
    <p
      role="status"
      class="min-h-5 text-sm text-mute"
    >
      <template v-if="anyLikes && updating">
        Updating
      </template>
      <span
        v-else-if="anyLikes && picks && !failed"
        class="sr-only"
      >{{ shown.length === 0 ? 'No picks this week' : shown.length === 1 ? '1 pick this week' : `${shown.length} picks this week` }}</span>
    </p>

    <p v-if="!anyLikes">
      Choose a few things you like and your picks show up here.
    </p>
    <template v-else>
      <p
        v-if="failed"
        role="alert"
        class="mb-3 text-danger"
      >
        Your picks didn't update. <button
          type="button"
          class="look-link"
          @click="refresh(false)"
        >
          Try again
        </button>
      </p>
      <EventList
        v-if="shown.length > 0"
        class="likes-picks"
        :class="{ 'opacity-60': updating }"
        :events="shown"
        view-mode="compact"
        :day-heading-level="3"
        :recommendation-reasons="reasons"
        hide-venue
      />
      <p v-else-if="picks && !updating && !failed">
        Nothing this week matches yet.<template v-if="getsEmail">
          Your Wednesday email still lists everything coming up.
        </template>
      </p>
      <div
        v-else-if="!failed"
        class="h-40 animate-pulse rounded-lg bg-soft motion-reduce:animate-none"
        aria-hidden="true"
      />
      <p
        v-if="onlyVenues && getsEmail"
        class="mt-4 text-mute"
      >
        To get picks in your Wednesday email too, add a kind of music, an artist or a few words of your own.
      </p>
      <p
        v-if="shown.length > 0"
        class="mt-4"
      >
        <NuxtLink
          to="/?myEvents=recommended"
          class="look-link"
        >See all your picks</NuxtLink>
      </p>
    </template>
  </section>
</template>

<style scoped>
/* The column is too narrow to cut titles to one line */
.likes-picks :deep(.look-row-title) {
  white-space: normal;
}
</style>
