<script setup lang="ts">
import { nextTick } from 'vue'
import type { FacetsData } from '~/composables/useEventFacets'
import { areaNameFor } from '~/lib/area'
import type { HeadlineNames } from '~/lib/headline'
import { barWhat, barWhen, barWhere, type BarCell } from '~/lib/phoneBar'
import { defaultAreaShown, type SidebarSection } from '~/lib/sidebar'

// Phones and tablets: When, Where and What across the top, pinned while the
// list scrolls. Each opens its part of the filters in a sheet from the bottom.
// Beneath, search, For you and the choice between posters and a list.
const props = defineProps<{
  venues: { id: string, name: string, slug: string, city?: string | null, regionId?: string | null, latitude?: number | null, longitude?: number | null }[]
  genres: string[]
  genreLabels: Record<string, string>
  facets?: FacetsData | null
  total: number
  loading: boolean
  // The events listed now, which decides the genres What offers, as on desktop
  resultCount: number
}>()

const viewMode = defineModel<'card' | 'compact'>('viewMode', { required: true })
// The bar had to shorten something, so the page spells the filters out
const shortened = defineModel<boolean>('shortened', { default: false })

const { loggedIn } = useUserSession()
const { open: chatOpen } = useChatPanel()
const { filters, mapNarrows, needsArea, setField } = useEventFilters()
const { areas, areaSlug } = useArea()
const { getEventTypeLabel } = useEventTypeLabels()
const { getGenreLabel } = useGenreLabels()

const names: HeadlineNames = {
  // Never a raw slug, which could name a hidden area
  region: slug => areaNameFor(slug, props.facets?.regionNames ?? {}, areas.value) ?? undefined,
  venue: id => props.venues.find(v => v.id === id)?.name,
  eventType: type => getEventTypeLabel(type) ?? undefined,
  genre: slug => props.genreLabels[slug] ?? getGenreLabel(slug),
}

type Sheet = 'when' | 'where' | 'what' | 'forYou'

const cells = computed<Array<BarCell & { key: Sheet, label: string }>>(() => [
  { key: 'when', label: 'When', ...barWhen(filters.value) },
  { key: 'where', label: 'Where', ...barWhere(filters.value, names, mapNarrows.value, defaultAreaShown(needsArea(), areaSlug.value)) },
  { key: 'what', label: 'What', ...barWhat(filters.value, names) },
])
// A very narrow screen can still cut an answer short; then it is spelled out too
const barEl = ref<HTMLElement | null>(null)
const overflowing = ref(false)
function measure() {
  overflowing.value = [...(barEl.value?.querySelectorAll<HTMLElement>('.look-bar-answer') ?? [])]
    .some(el => el.scrollWidth > el.clientWidth + 1)
}
let resizeWatch: ResizeObserver | null = null
// A sheet left open while the window grows past the phone layout closes
let wideQuery: ReturnType<typeof window.matchMedia> | null = null
const onWide = () => { if (wideQuery?.matches) sheet.value = null }
onMounted(() => {
  resizeWatch = new ResizeObserver(measure)
  if (barEl.value) resizeWatch.observe(barEl.value)
  wideQuery = window.matchMedia('(min-width: 64rem)')
  wideQuery.addEventListener('change', onWide)
})
onBeforeUnmount(() => {
  resizeWatch?.disconnect()
  wideQuery?.removeEventListener('change', onWide)
})
watch(cells, () => nextTick(measure), { deep: true })
watchEffect(() => {
  shortened.value = cells.value.some(c => c.shortened) || overflowing.value
})

const forYouOn = computed(() => loggedIn.value && (filters.value.recommended
  || filters.value.filterByFavoriteArtists || filters.value.filterByFavoriteVenues
  || filters.value.filterByFavoriteGenres))

const SHEETS: Record<Sheet, { title: string, sections: SidebarSection[] }> = {
  when: { title: 'When', sections: ['when'] },
  where: { title: 'Where', sections: ['where'] },
  what: { title: 'What', sections: ['what'] },
  forYou: { title: 'For you', sections: ['forYou'] },
}
const sheet = ref<Sheet | null>(null)
const sheetOpen = computed({
  get: () => sheet.value !== null,
  set: (open: boolean) => { if (!open) sheet.value = null },
})
// The sheet's own title stays while it slides away
const lastSheet = ref<Sheet>('when')
function openSheet(key: Sheet) {
  lastSheet.value = key
  sheet.value = key
}

const showLabel = computed(() => {
  if (props.loading) return 'Show events'
  return `Show ${props.total.toLocaleString('en-US')} ${props.total === 1 ? 'event' : 'events'}`
})

// Search opens in place of the search and For you buttons, and stays open
// while it has words. The view switch stays.
const searching = ref(false)
const searchInput = ref<{ inputRef?: HTMLInputElement } | null>(null)
const searchText = computed({
  get: () => filters.value.searchQuery,
  set: (value: string) => setField('searchQuery', value),
})
const searchShown = computed(() => searching.value || filters.value.searchQuery !== '')
function onSearchEscape() {
  if (filters.value.searchQuery === '') closeSearch()
  else searchText.value = ''
}
const searchButton = ref<HTMLButtonElement | null>(null)
async function openSearch() {
  searching.value = true
  await nextTick()
  searchInput.value?.inputRef?.focus()
}
async function closeSearch() {
  searchText.value = ''
  searching.value = false
  await nextTick()
  searchButton.value?.focus()
}

defineExpose({ openSheet, openSearch })
</script>

<template>
  <!-- Safari on iPhones shows the tap flash only where something listens for touches -->
  <div
    class="look-phonebar lg:hidden"
    @touchstart.passive="() => {}"
  >
    <div
      ref="barEl"
      class="look-bar"
      role="group"
      aria-label="Filters"
    >
      <button
        v-for="cell in cells"
        :key="cell.key"
        type="button"
        class="look-bar-cell"
        :class="{ 'is-set': cell.set }"
        aria-haspopup="dialog"
        @click="openSheet(cell.key)"
      >
        <span class="look-bar-label">{{ cell.label }}</span>
        <span class="look-bar-answer">{{ cell.text }}</span>
      </button>
    </div>

    <div class="look-bar-row">
      <template v-if="searchShown">
        <UInput
          ref="searchInput"
          v-model="searchText"
          placeholder="Search events, artists..."
          aria-label="Search events, artists and venues"
          icon="i-heroicons-magnifying-glass"
          class="flex-1 min-w-0"
          @keydown.esc="onSearchEscape"
        />
        <button
          type="button"
          class="look-bar-button"
          aria-label="Clear and close search"
          @click="closeSearch"
        >
          <UIcon
            name="i-heroicons-x-mark"
            class="w-5 h-5"
            aria-hidden="true"
          />
        </button>
      </template>
      <template v-else>
        <button
          ref="searchButton"
          type="button"
          class="look-bar-button"
          aria-label="Search"
          @click="openSearch"
        >
          <UIcon
            name="i-heroicons-magnifying-glass"
            class="w-5 h-5"
            aria-hidden="true"
          />
        </button>
        <!-- Filled in while any of its switches is on, which screen readers hear as "on" -->
        <button
          v-if="loggedIn"
          type="button"
          class="look-bar-button px-3"
          :class="{ 'bg-ink text-on-ink': forYouOn }"
          aria-haspopup="dialog"
          @click="openSheet('forYou')"
        >
          For you<span
            v-if="forYouOn"
            class="sr-only"
          >, on</span>
        </button>
      </template>
      <!-- Tablets only: phones have it in the menu, and the desktop sidebar has its own -->
      <button
        type="button"
        class="look-link hidden md:inline shrink-0 text-[15px] font-semibold"
        aria-haspopup="dialog"
        @click="chatOpen = true"
      >
        Ask a question
      </button>
      <div
        class="ml-auto shrink-0 inline-flex rounded-lg ring-[1.5px] ring-ink overflow-hidden text-[15px]"
        role="group"
        aria-label="How events are shown"
      >
        <button
          v-for="choice in [{ value: 'card', label: 'Posters' }, { value: 'compact', label: 'List' }] as const"
          :key="choice.value"
          type="button"
          class="look-bar-choice px-3 py-1.5 font-semibold"
          :class="viewMode === choice.value ? 'bg-ink text-on-ink' : 'bg-paper text-ink'"
          :aria-pressed="viewMode === choice.value"
          @click="viewMode = choice.value"
        >
          {{ choice.label }}
        </button>
      </div>
    </div>

    <!-- A dialog, so focus stays inside, Escape closes it and focus goes back
         to the cell that opened it -->
    <USlideover
      v-model:open="sheetOpen"
      side="bottom"
      :title="SHEETS[lastSheet].title"
      :ui="{ content: 'look-sheet', body: 'look-sheet-body', footer: 'look-sheet-footer' }"
    >
      <template #description>
        <span class="sr-only">Choose, then show the events.</span>
      </template>
      <template #body>
        <EventFiltersSidebar
          :only="SHEETS[lastSheet].sections"
          :venues="venues"
          :genres="genres"
          :genre-labels="genreLabels"
          :facets="facets ?? undefined"
          :result-count="resultCount"
        />
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="solid"
          size="lg"
          block
          class="look-tap"
          @click="sheet = null"
        >
          {{ showLabel }}
        </UButton>
      </template>
    </USlideover>
  </div>
</template>
