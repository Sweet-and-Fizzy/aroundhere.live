<script setup lang="ts">
import { nextTick } from 'vue'

defineProps<{
  venues?: { id: string; name: string; slug: string; city?: string | null; latitude?: number | null; longitude?: number | null }[]
  genres?: string[]
  genreLabels?: Record<string, string>
  facets?: {
    venueCounts: Record<string, number>
    genreCounts: Record<string, number>
    typeCounts: Record<string, number>
    cityCounts: Record<string, number>
    cityRegions: Record<string, string>
    regionNames?: Record<string, string>
    musicCount: number
    nonMusicCount: number
  }
  resultCount?: number
}>()

const emit = defineEmits<{
  tabChange: [tab: 'filters' | 'chat']
}>()

const STORAGE_KEY = 'sidebarActiveTab'

// Restoring the open sections also runs the one-time move from the old stored
// sidebar state, which drops a stored chat tab; it has to happen before the tab is read
const { restore: restoreSections } = useSidebarSections()

// Load active tab from localStorage
function loadActiveTab(): 'filters' | 'chat' {
  if (import.meta.client) {
    restoreSections()
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved === 'chat' || saved === 'filters') {
        return saved
      }
    } catch {
      // Ignore errors
    }
  }
  return 'filters'
}

// The server can't see localStorage, so while hydrating render the default tab
// and switch to the saved one after mount
const deferSavedTab = import.meta.client && useNuxtApp().isHydrating
const activeTab = ref<'filters' | 'chat'>(deferSavedTab ? 'filters' : loadActiveTab())

onMounted(() => {
  if (deferSavedTab) {
    activeTab.value = loadActiveTab()
  }
})

// Save active tab to localStorage and scroll chat to bottom
watch(activeTab, (newTab) => {
  if (import.meta.client) {
    localStorage.setItem(STORAGE_KEY, newTab)
  }

  // Scroll to bottom when switching to chat tab
  if (newTab === 'chat') {
    nextTick(() => {
      chatRef.value?.scrollToBottom()
    })
  }
})

// Emit tab changes so parent can adjust width
watch(activeTab, (newTab) => {
  emit('tabChange', newTab)
}, { immediate: true })

// Ref to chat component for parent access
const chatRef = ref<{ sendMessage: (message: string) => void; scrollToBottom: () => void } | null>(null)

// Open chat tab and send a message
function openChatWithMessage(message: string) {
  activeTab.value = 'chat'
  // Use nextTick to ensure chat component is visible before sending
  nextTick(() => {
    chatRef.value?.sendMessage(message)
    // Scroll after a delay to ensure the panel is fully rendered
    setTimeout(() => {
      chatRef.value?.scrollToBottom()
    }, 200)
  })
}

// Expose methods for the page
// Bring the filters forward, for the headline's parts
function showFilters() {
  activeTab.value = 'filters'
}

defineExpose({
  openChatWithMessage,
  showFilters,
})
</script>

<template>
  <div
    class="sidebar-tabs"
    :class="{ 'chat-active': activeTab === 'chat' }"
  >
    <!-- Tab Headers -->
    <div class="tab-headers">
      <button
        class="tab-header"
        :class="{ active: activeTab === 'filters' }"
        @click="activeTab = 'filters'"
      >
        <UIcon
          name="i-heroicons-adjustments-horizontal"
          class="w-4 h-4"
        />
        Filters
      </button>
      <button
        class="tab-header"
        :class="{ active: activeTab === 'chat' }"
        @click="activeTab = 'chat'"
      >
        <UIcon
          name="i-heroicons-chat-bubble-left-right"
          class="w-4 h-4"
        />
        Chat
      </button>
    </div>

    <!-- Tab Content -->
    <div class="tab-content">
      <!-- Filters Tab -->
      <div
        v-show="activeTab === 'filters'"
        class="tab-panel"
      >
        <EventFiltersSidebar
          :venues="venues"
          :genres="genres"
          :genre-labels="genreLabels"
          :facets="facets"
          :result-count="resultCount"
        />
      </div>

      <!-- Chat Tab -->
      <div
        v-show="activeTab === 'chat'"
        class="tab-panel chat-panel"
      >
        <ChatInterface ref="chatRef" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.sidebar-tabs {
  display: flex;
  flex-direction: column;
}

.sidebar-tabs.chat-active {
  height: 100%;
}

.tab-headers {
  display: flex;
  border-bottom: 1px solid var(--look-line);
  flex-shrink: 0;
}

.tab-header {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--look-mute);
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  cursor: pointer;
  transition: all 0.15s;
}

.tab-header:hover {
  color: var(--look-ink);
  background: none;
}

.tab-header.active {
  color: var(--look-ink);
  border-bottom-color: var(--look-ink);
  background: none;
}

.tab-content {
  min-height: 0;
  overflow: hidden;
  margin: 0 -0.5rem;
}

.chat-active .tab-content {
  margin: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.tab-panel {
}

.chat-active .tab-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
}

/* Room on each side for the focus ring, which this scrolling panel would
   otherwise cut off; .tab-content overhangs by the same amount */
.tab-panel:not(.chat-panel) {
  padding: 0 0.5rem 1rem;
  overflow-y: auto;
  max-height: calc(100vh - 8rem);
}

.chat-panel {
  padding: 0;
  overflow: hidden;
  flex: 1;
  display: flex;
  flex-direction: column;
}

/* Smooth scrollbar for filters */
.tab-panel:not(.chat-panel)::-webkit-scrollbar {
  width: 0.375rem;
}

.tab-panel:not(.chat-panel)::-webkit-scrollbar-track {
  background: transparent;
}

.tab-panel:not(.chat-panel)::-webkit-scrollbar-thumb {
  background: var(--look-line);
  border-radius: 0.1875rem;
}

.tab-panel:not(.chat-panel)::-webkit-scrollbar-thumb:hover {
  background: var(--look-mute);
}
</style>
