<script setup lang="ts">
// The account area's pages: a side list on wide screens, one row that scrolls
// sideways on narrow ones.
import { nextTick } from 'vue'
import { ACCOUNT_GROUPS } from '~/lib/accountArea'

const route = useRoute()
const row = ref<HTMLElement | null>(null)

// On a narrow screen the open page's tab may be off the edge of the row
function showCurrent() {
  const tab = row.value?.querySelector<HTMLElement>('[aria-current="page"]')
  if (!row.value || !tab) return
  row.value.scrollLeft = tab.offsetLeft - (row.value.clientWidth - tab.offsetWidth) / 2
}
onMounted(showCurrent)
watch(() => route.path, () => nextTick(showCurrent))
</script>

<template>
  <nav aria-label="Your account">
    <div
      ref="row"
      class="relative flex gap-2 overflow-x-auto border-b border-line pb-3 lg:block lg:space-y-6 lg:overflow-visible lg:border-0 lg:pb-0"
    >
      <div
        v-for="group in ACCOUNT_GROUPS"
        :key="group.heading"
        class="contents lg:block"
      >
        <h2 class="look-group-name max-lg:sr-only">
          {{ group.heading }}
        </h2>
        <ul class="flex shrink-0 gap-2 lg:block">
          <li
            v-for="link in group.links"
            :key="link.to"
          >
            <NuxtLink
              :to="link.to"
              class="block whitespace-nowrap rounded-lg px-3 py-2 font-semibold text-ink hover:bg-marker hover:text-on-marker aria-[current=page]:bg-soft aria-[current=page]:hover:bg-marker lg:-ml-3"
            >
              {{ link.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </div>
  </nav>
</template>
