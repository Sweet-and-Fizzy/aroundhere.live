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
  viewChange: [view: 'filters' | 'chat']
}>()

// The filters, or the chat in their place. Always the filters on arrival.
const view = ref<'filters' | 'chat'>('filters')
watch(view, v => emit('viewChange', v))

// The one-time move from the old stored sidebar state, which also drops a stored chat tab
const { restore: restoreSections } = useSidebarSections()
// The server can't see what was open, so while hydrating wait until mounted
if (import.meta.client && !useNuxtApp().isHydrating) restoreSections()
else onMounted(restoreSections)

const chatRef = ref<{ scrollToBottom: () => void, focusInput?: () => void } | null>(null)
const askLink = ref<HTMLElement | null>(null)
const backLink = ref<HTMLButtonElement | null>(null)

async function askQuestion() {
  view.value = 'chat'
  await nextTick()
  chatRef.value?.scrollToBottom()
  backLink.value?.focus()
}

async function backToFilters() {
  view.value = 'filters'
  await nextTick()
  askLink.value?.focus()
}

// Bring the filters forward, for the headline's parts
function showFilters() {
  view.value = 'filters'
}

defineExpose({ showFilters })
</script>

<template>
  <div
    class="home-sidebar"
    :class="{ 'chat-active': view === 'chat' }"
  >
    <div
      v-show="view === 'filters'"
      class="filters-panel"
    >
      <EventFiltersSidebar
        :venues="venues"
        :genres="genres"
        :genre-labels="genreLabels"
        :facets="facets"
        :result-count="resultCount"
      />
      <button
        ref="askLink"
        type="button"
        class="look-link mt-3 text-sm"
        @click="askQuestion"
      >
        Ask a question
      </button>
    </div>

    <div
      v-if="view === 'chat'"
      class="chat-panel"
    >
      <button
        ref="backLink"
        type="button"
        class="look-link mb-3 self-start text-sm"
        @click="backToFilters"
      >
        Back to filters
      </button>
      <ChatInterface ref="chatRef" />
    </div>
  </div>
</template>

<style scoped>
.home-sidebar {
  display: flex;
  flex-direction: column;
}

.home-sidebar.chat-active {
  height: 100%;
}

/* Room on each side for the focus ring, which this scrolling panel would
   otherwise cut off: the panel overhangs by the padding it adds */
.filters-panel {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin: 0 -0.5rem;
  /* No top padding: the search sticks to the very top, so nothing shows above it */
  padding: 0 0.5rem 1rem;
  overflow-y: auto;
  max-height: calc(100vh - 8rem);
}

.filters-panel > :first-child {
  align-self: stretch;
}

.chat-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.filters-panel::-webkit-scrollbar {
  width: 0.375rem;
}

.filters-panel::-webkit-scrollbar-track {
  background: transparent;
}

.filters-panel::-webkit-scrollbar-thumb {
  background: var(--look-line);
  border-radius: 0.1875rem;
}

.filters-panel::-webkit-scrollbar-thumb:hover {
  background: var(--look-mute);
}
</style>
