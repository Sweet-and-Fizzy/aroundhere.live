<script setup lang="ts">
// A calendar feed's two ways in: a link that opens the visitor's calendar app,
// and the address to copy into one that needs it typed
const props = defineProps<{
  address: string
  subscribe: string
}>()

const copied = ref(false)
let reset: ReturnType<typeof setTimeout> | undefined

async function copyAddress() {
  try {
    await navigator.clipboard.writeText(props.address)
    copied.value = true
    clearTimeout(reset)
    reset = setTimeout(() => { copied.value = false }, 2000)
  } catch {
    // No clipboard access: the address is in the field to select by hand
  }
}

onBeforeUnmount(() => clearTimeout(reset))
</script>

<template>
  <div class="space-y-3">
    <UButton
      :href="subscribe"
      external
      rel="nofollow"
      color="primary"
      icon="i-heroicons-calendar-days"
    >
      Open in calendar app
    </UButton>

    <div>
      <label class="block text-xs text-gray-600 mb-1">
        Or copy this address into your calendar app
        <span class="flex items-center gap-2 mt-1">
          <input
            :value="address"
            readonly
            class="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
            @focus="($event.target as HTMLInputElement).select()"
          >
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
            @click="copyAddress"
          >
            <span aria-live="polite">{{ copied ? 'Copied' : 'Copy' }}</span>
          </UButton>
        </span>
      </label>
    </div>
  </div>
</template>
