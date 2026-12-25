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
    <label class="flex items-center gap-2 cursor-pointer py-1">
      <input
        type="checkbox"
        :checked="recommended"
        class="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
        @change="emit('update:recommended', !recommended)"
      >
      <span class="text-sm flex-1 font-medium">
        Matches what I like
      </span>
    </label>

    <div
      class="space-y-1 pt-3 border-t border-gray-200"
      role="group"
      :aria-labelledby="`${uid}-only`"
    >
      <p
        :id="`${uid}-only`"
        class="text-xs text-gray-500 font-medium uppercase tracking-wide"
      >
        Only from my
      </p>

      <div
        v-for="row in switches"
        :key="row.kind"
      >
        <label class="flex items-center gap-2 cursor-pointer py-1">
          <input
            type="checkbox"
            :checked="row.on"
            :aria-describedby="row.empty ? `${uid}-none-${row.kind}` : undefined"
            class="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
            @change="emit('toggle', row.kind, !row.on)"
          >
          <span class="text-sm flex-1">
            {{ row.label }}
          </span>
          <span
            v-if="row.count > 0"
            class="text-xs text-gray-600"
          >
            {{ row.count }}
          </span>
        </label>
        <p
          v-if="row.empty"
          :id="`${uid}-none-${row.kind}`"
          class="pl-6 pb-1 text-xs text-gray-500"
        >
          You haven't picked any yet.
          <NuxtLink
            to="/interests"
            class="font-medium text-primary-700 underline hover:text-primary-800"
            :aria-label="`Pick ${row.label.toLowerCase()}`"
          >
            Pick some
          </NuxtLink>
        </p>
      </div>
    </div>

    <NuxtLink
      to="/interests"
      class="block pt-2 border-t border-gray-200 text-xs font-medium text-gray-600 hover:text-primary-700 underline"
    >
      Change what I like
    </NuxtLink>
  </div>
</template>
