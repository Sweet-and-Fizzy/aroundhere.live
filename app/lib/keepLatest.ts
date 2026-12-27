// Something asked for again and again, such as the account's settings or its
// picks. Only the newest answer is kept, and the last one stays while asking
// again or when that fails.
import { ref, shallowRef } from 'vue'
import type { Ref, ShallowRef } from 'vue'

export interface Latest<T> {
  value: ShallowRef<T | null>
  updating: Ref<boolean>
  failed: Ref<boolean>
  refresh: () => Promise<void>
}

export function keepLatest<T>(load: () => Promise<T>): Latest<T> {
  const value = shallowRef<T | null>(null)
  const updating = ref(false)
  const failed = ref(false)
  let asked = 0

  async function refresh() {
    const id = ++asked
    updating.value = true
    try {
      const answer = await load()
      if (id !== asked) return
      value.value = answer
      failed.value = false
    } catch {
      if (id !== asked) return
      failed.value = true
    }
    updating.value = false
  }

  return { value, updating, failed, refresh }
}
