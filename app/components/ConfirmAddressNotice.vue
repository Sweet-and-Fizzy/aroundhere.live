<script setup lang="ts">
import { nextTick } from 'vue'

// Shown across the account area while the Wednesday email cannot reach the
// account's address because it was never confirmed
const { preferences, refresh } = useAccountPreferences()

const state = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle')

const message = ref<HTMLElement | null>(null)

async function send() {
  if (state.value === 'sending') return
  state.value = 'sending'
  try {
    // Goes to the account's own address; nothing is sent from here
    const { sent } = await $fetch('/api/user/confirm-email-link', { method: 'POST' })
    if (sent) {
      state.value = 'sent'
      // The button is gone, so focus goes to what took its place
      await nextTick()
      message.value?.focus()
    } else {
      // Nothing was sent because the address is already confirmed
      state.value = 'idle'
      await refresh()
    }
  } catch {
    state.value = 'failed'
  }
}
</script>

<template>
  <div
    v-if="preferences && !preferences.weeklyEmailReaches"
    class="look-on-soft mb-6 rounded-md border-l-4 border-ink bg-soft px-4 py-3 text-ink"
  >
    Your email address isn't confirmed yet. The Wednesday email only goes to confirmed addresses.
    <span
      ref="message"
      role="status"
      tabindex="-1"
      class="font-semibold"
    >{{ state === 'sent' ? 'Sent. Check your inbox.' : '' }}</span>
    <button
      v-if="state !== 'sent'"
      type="button"
      class="look-link"
      :aria-disabled="state === 'sending'"
      @click="send"
    >
      Email me a link to confirm it
    </button>
    <span
      v-if="state === 'failed'"
      role="alert"
      class="block text-danger"
    >That didn't send. Please try again in a little while.</span>
  </div>
</template>
