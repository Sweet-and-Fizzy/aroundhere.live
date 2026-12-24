/**
 * For a map that narrows the events list. When the home area changes, every map
 * is rebuilt on the new view (the key). A map that was open at the time would
 * report the venues in that view as it opens and narrow the list again, straight
 * after the change cleared the narrowing; while `quiet` is true the page ignores
 * what the map reports. Call `settled` on the map's `ready`, after which a
 * person's move narrows as usual. A map opened by a person is never quiet.
 */
import { ref, watch } from 'vue'

export function useMapRemount(isOpen: () => boolean) {
  const { picks } = useArea()
  const quiet = ref(false)

  watch(picks, () => {
    if (isOpen()) quiet.value = true
  }, { flush: 'sync' })
  watch(isOpen, (open) => {
    if (!open) quiet.value = false
  }, { flush: 'sync' })

  return {
    key: picks,
    quiet,
    settled: () => {
      quiet.value = false
    },
  }
}
