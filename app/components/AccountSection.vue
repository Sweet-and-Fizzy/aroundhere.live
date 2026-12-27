<script setup lang="ts">
// One setting in the account area: a heading, a line of explanation, its
// control, and whether the last change to it was saved
import type { SaveState } from '~/lib/accountSettings'

defineProps<{
  heading: string
  /** Ids for the control's aria-labelledby and aria-describedby */
  headingId: string
  about?: string
  state?: SaveState
  /** The control sits at the right of the heading, as a switch does */
  beside?: boolean
}>()
</script>

<template>
  <section class="border-t border-line py-6 first-of-type:border-0">
    <div :class="beside ? 'flex items-start justify-between gap-6' : 'space-y-3'">
      <div>
        <h2
          :id="headingId"
          class="text-lg font-semibold leading-snug"
        >
          {{ heading }}
        </h2>
        <p
          v-if="about"
          :id="`${headingId}-about`"
          class="mt-1 text-mute"
        >
          {{ about }}
        </p>
      </div>
      <slot />
    </div>
    <p
      role="status"
      class="text-sm text-mute"
      :class="{ 'mt-2': state === 'saved' || state === 'saving' }"
    >
      <template v-if="state === 'saving'">
        Saving
      </template>
      <template v-else-if="state === 'saved'">
        Saved
      </template>
    </p>
    <p
      v-if="state === 'failed'"
      role="alert"
      class="mt-2 text-sm text-danger"
    >
      That didn't save. Please try again.
    </p>
  </section>
</template>
