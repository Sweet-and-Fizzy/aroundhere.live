<script setup lang="ts">
import { showBackToTop } from '~/lib/backToTop'

// A small round button, bottom right on every page, once the visitor has scrolled
// well down. It sits above the chat button on the pages that have one.
const isVisible = ref(false)

function checkScroll() {
  isVisible.value = showBackToTop(window.scrollY, window.innerHeight)
}

function scrollToTop() {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' })
}

onMounted(() => {
  window.addEventListener('scroll', checkScroll, { passive: true })
  window.addEventListener('resize', checkScroll, { passive: true })
  checkScroll()
})

onUnmounted(() => {
  window.removeEventListener('scroll', checkScroll)
  window.removeEventListener('resize', checkScroll)
})
</script>

<template>
  <Transition name="fade">
    <button
      v-if="isVisible"
      type="button"
      class="fixed bottom-[5.5rem] right-6 z-40 w-11 h-11 flex items-center justify-center rounded-full bg-paper text-ink ring-[1.5px] ring-ink hover:bg-marker hover:text-on-marker transition-colors"
      aria-label="Back to top"
      @click="scrollToTop"
    >
      <UIcon
        name="i-heroicons-arrow-up"
        class="w-5 h-5"
        aria-hidden="true"
      />
    </button>
  </Transition>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
