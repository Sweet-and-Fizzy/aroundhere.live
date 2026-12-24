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
  // A map reports its view as it opens and as it settles on where to open.
  // That narrows the list but is not the person acting. What it reports once
  // they have used it (pointer, wheel or key on the map or its controls) is.
  const byPerson = ref(false)

  watch(picks, () => {
    if (isOpen()) quiet.value = true
    byPerson.value = false
  }, { flush: 'sync' })
  watch(isOpen, (open) => {
    if (!open) {
      quiet.value = false
      byPerson.value = false
    }
  }, { flush: 'sync' })

  return {
    key: picks,
    quiet,
    byPerson,
    settled: () => {
      quiet.value = false
    },
    used: () => {
      byPerson.value = true
    },
  }
}
