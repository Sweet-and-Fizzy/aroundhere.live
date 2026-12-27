// How the What you like page saves: text on leaving its box, and choices that
// can be saving several at a time
import { computed, reactive, ref } from 'vue'
import type { SaveState } from './accountSettings'

export function textSaver(save: (text: string) => Promise<unknown>) {
  const text = ref('')
  const state = ref<SaveState>('idle')
  // The box holds something typed and not saved
  let typed = false
  // The box was left again while a save was under way
  let leftAgain = false

  function type(value: string) {
    text.value = value
    typed = true
    if (state.value !== 'saving') state.value = 'idle'
  }

  /** Takes in what the account has, leaving anything typed alone */
  function accept(value: string) {
    if (!typed && state.value !== 'saving') text.value = value
  }

  /** True when this call saved something */
  async function leave(): Promise<boolean> {
    if (!typed) return false
    if (state.value === 'saving') {
      leftAgain = true
      return false
    }
    state.value = 'saving'
    try {
      do {
        leftAgain = false
        const sent = text.value
        await save(sent)
        typed = text.value !== sent
      } while (typed && leftAgain)
      state.value = typed ? 'idle' : 'saved'
      return true
    } catch {
      state.value = 'failed'
      return false
    }
  }

  return { text, state, type, accept, leave }
}

/** One line for a group of choices. A failure is named, and stays until that one is tried again. */
export function groupSaves() {
  const pending = reactive(new Map<string, string>())
  const failed = reactive(new Map<string, string>())
  const any = ref(false)

  return {
    state: computed<SaveState>(() => failed.size > 0 ? 'failed' : pending.size > 0 ? 'saving' : any.value ? 'saved' : 'idle'),
    problem: computed(() => {
      const names = [...failed.values()]
      if (names.length === 0) return undefined
      const last = names.pop()
      return `${names.length > 0 ? `${names.join(', ')} and ${last}` : last} didn't save. Please try again.`
    }),
    start(id: string, name: string) {
      failed.delete(id)
      any.value = true
      pending.set(id, name)
    },
    finish(id: string, ok: boolean) {
      const name = pending.get(id)
      pending.delete(id)
      if (!ok && name) failed.set(id, name)
    },
  }
}
