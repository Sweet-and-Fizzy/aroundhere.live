<script setup lang="ts">
import { unsubscribeCopy, unsubscribeKindOf } from '~~/shared/utils/unsubscribe'

// Unsubscribing takes a click, not a page load, because mail scanners follow links.
definePageMeta({ title: 'Unsubscribe' })
useSeoMeta({ robots: 'noindex' })

const route = useRoute()
const status = ref<'idle' | 'working' | 'done' | 'error'>('idle')
// What the link says it turns off, then what the server says it did turn off
const kind = ref(unsubscribeKindOf(route.query.token))
const copy = computed(() => unsubscribeCopy(kind.value))

async function unsubscribe() {
  status.value = 'working'
  try {
    const result = await $fetch('/api/unsubscribe', {
      method: 'POST',
      query: { token: route.query.token },
    })
    kind.value = result.kind
    status.value = 'done'
  } catch {
    status.value = 'error'
  }
}
</script>

<template>
  <div class="flex items-center justify-center py-12 px-4">
    <div class="max-w-md w-full text-center">
      <h1 class="text-2xl font-bold text-gray-900 mb-4">
        {{ copy.heading }}
      </h1>

      <template v-if="status === 'done'">
        <p class="text-gray-700 mb-4">
          {{ copy.done }}
        </p>
        <NuxtLink
          to="/settings"
          class="underline text-gray-700"
        >
          Manage your settings
        </NuxtLink>
      </template>

      <template v-else-if="status === 'error'">
        <p class="text-gray-700 mb-4">
          {{ copy.failed }}
        </p>
        <NuxtLink
          to="/settings"
          class="underline text-gray-700"
        >
          Go to settings
        </NuxtLink>
      </template>

      <template v-else>
        <p class="text-gray-700 mb-6">
          {{ copy.ask }}
        </p>
        <UButton
          :loading="status === 'working'"
          @click="unsubscribe"
        >
          Unsubscribe
        </UButton>
      </template>
    </div>
  </div>
</template>
