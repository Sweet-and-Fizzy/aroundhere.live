<script setup lang="ts">
import { nextTick } from 'vue'

// "Ask a question" from the phone menu: the chat, sliding in from the side. A
// dialog, so focus stays inside it and Escape closes it.
const { open } = useChatPanel()
const chatRef = ref<{ scrollToBottom: () => void } | null>(null)

watch(open, async (isOpen) => {
  if (!isOpen) return
  await nextTick()
  chatRef.value?.scrollToBottom()
})
</script>

<template>
  <USlideover
    v-model:open="open"
    side="right"
    title="Ask a question"
    description="Ask about events, artists and venues around here."
    :ui="{ content: 'bg-paper text-ink sm:max-w-md' }"
  >
    <template #content>
      <div class="flex h-full flex-col">
        <div class="flex h-16 flex-shrink-0 items-center justify-between border-b border-line px-4">
          <!-- The dialog's own title names it for screen readers -->
          <span
            class="font-display text-lg font-bold"
            aria-hidden="true"
          >Ask a question</span>
          <button
            type="button"
            class="-mr-2 p-2 text-mute hover:text-ink"
            aria-label="Close"
            @click="open = false"
          >
            <UIcon
              name="i-heroicons-x-mark"
              class="h-6 w-6"
              aria-hidden="true"
            />
          </button>
        </div>
        <div class="flex min-h-0 flex-1 flex-col">
          <ChatInterface
            ref="chatRef"
            hide-header
          />
        </div>
      </div>
    </template>
  </USlideover>
</template>
