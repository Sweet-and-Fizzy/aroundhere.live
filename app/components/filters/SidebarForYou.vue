<script setup lang="ts">
import { useId } from 'vue'
// Unique, since the sidebar can be on the page twice
const uid = useId()
import type { FavoriteKind, ForYouSwitch } from '~/lib/sidebar'

// The For you section of the desktop sidebar: the switches come from forYouSwitches
defineProps<{
  recommended: boolean
  switches: ForYouSwitch[]
}>()

const emit = defineEmits<{
  'update:recommended': [value: boolean]
  'toggle': [kind: FavoriteKind, value: boolean]
}>()
</script>

<template>
  <div class="space-y-3">
    <label class="look-check">
      <input
        type="checkbox"
        :checked="recommended"
        @change="emit('update:recommended', !recommended)"
      >
      <span class="font-medium">
        Matches what I like
      </span>
    </label>

    <div
      class="pt-3 border-t border-line"
      role="group"
      :aria-labelledby="`${uid}-only`"
    >
      <p
        :id="`${uid}-only`"
        class="look-group-name"
      >
        Only from my
      </p>

      <div
        v-for="row in switches"
        :key="row.kind"
      >
        <label class="look-check">
          <input
            type="checkbox"
            :checked="row.on"
            :aria-describedby="row.empty ? `${uid}-none-${row.kind}` : undefined"
            @change="emit('toggle', row.kind, !row.on)"
          >
          <span>
            {{ row.label }}
          </span>
          <span
            v-if="row.count > 0"
            class="look-check-count"
          >
            {{ row.count }}
          </span>
        </label>
        <p
          v-if="row.empty"
          :id="`${uid}-none-${row.kind}`"
          class="pl-6 pb-1 text-sm text-mute"
        >
          You haven't picked any yet.
          <NuxtLink
            to="/account/likes"
            class="look-link"
            :aria-label="`Pick ${row.label.toLowerCase()}`"
          >
            Pick some
          </NuxtLink>
        </p>
      </div>
    </div>

    <div class="flex flex-col items-start gap-2 pt-3 border-t border-line">
      <NuxtLink
        to="/account/likes"
        class="look-link text-sm"
      >
        Change what I like
      </NuxtLink>
      <!-- Saved events have their own page -->
      <NuxtLink
        to="/account/saved"
        class="look-link text-sm"
      >
        My saved events
      </NuxtLink>
    </div>
  </div>
</template>
