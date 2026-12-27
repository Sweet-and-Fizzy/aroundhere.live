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
  /** Says what failed, where the section holds several things */
  problem?: string
  /** The control sits at the right of the heading, as a switch does */
  beside?: boolean
}>()
</script>

<template>
  <section class="border-t border-line pb-4 pt-6 first-of-type:border-0">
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
    <!-- Always takes up its line: if the sections below moved as a save began,
         a click already under way on one of them would miss -->
    <div class="mt-2 min-h-5 text-sm">
      <p
        role="status"
        class="text-mute"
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
        class="text-danger"
      >
        {{ problem ?? 'That didn\'t save. Please try again.' }}
      </p>
    </div>
  </section>
</template>
