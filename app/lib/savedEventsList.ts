// The list on the Saved events page. Only the latest load counts: an earlier
// choice that answers late, or fails late, changes nothing.
import { ref, type Ref } from 'vue'

export interface SavedPage<T> { events: T[], pagination: { hasMore: boolean } }

export function savedEventsList<T>(fetchPage: (choice: string, offset: number) => Promise<SavedPage<T>>) {
  const events = ref([]) as Ref<T[]>
  const hasMore = ref(false)
  // True until the first answer, so the page never says nothing is saved before it knows
  const loading = ref(true)
  const failed = ref(false)
  let latest = 0

  async function load(choice: string, offset: number) {
    const request = ++latest
    loading.value = true
    failed.value = false
    try {
      const page = await fetchPage(choice, offset)
      if (request !== latest) return
      events.value = offset === 0 ? page.events : [...events.value, ...page.events]
      hasMore.value = page.pagination.hasMore
    } catch {
      if (request === latest) failed.value = true
    } finally {
      if (request === latest) loading.value = false
    }
  }

  return { events, hasMore, loading, failed, load }
}
