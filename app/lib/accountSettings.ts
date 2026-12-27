// Settings that save as they change. Each save sends only its own change, so a
// page left open cannot put back a setting changed elsewhere since, such as an
// unsubscribe made from an email.
import { reactive } from 'vue'

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

export interface SettingSaver<T extends object> {
  values: T
  /** How the last change to each setting went */
  states: Record<keyof T, SaveState>
  /** True once saved; false when the save failed and the setting went back */
  set: <K extends keyof T>(field: K, value: T[K]) => Promise<boolean>
  /** Takes in what the account has now, leaving changes still being saved */
  accept: (fresh: T) => void
}

export function settingSaver<T extends object>(initial: T, save: (change: Partial<T>) => Promise<unknown>): SettingSaver<T> {
  const fields = Object.keys(initial) as Array<keyof T>
  const values = reactive({ ...initial }) as T
  const states = reactive(Object.fromEntries(fields.map(f => [f, 'idle']))) as Record<keyof T, SaveState>
  // What the account has, as far as this page knows
  const saved = { ...initial }
  const latest = new Map<keyof T, number>()
  let queue: Promise<unknown> = Promise.resolve()
  let changes = 0

  function set<K extends keyof T>(field: K, value: T[K]): Promise<boolean> {
    const id = ++changes
    latest.set(field, id)
    values[field] = value
    states[field] = 'saving'

    const run = queue.then(async () => {
      let ok = true
      try {
        await save({ [field]: value } as unknown as Partial<T>)
        saved[field] = value
      } catch {
        ok = false
      }
      // A later change to the same setting speaks for it now
      if (latest.get(field) === id) {
        if (!ok) values[field] = saved[field]
        states[field] = ok ? 'saved' : 'failed'
      }
      return ok
    })
    queue = run
    return run
  }

  function accept(fresh: T) {
    for (const field of fields) {
      if (states[field] === 'saving') continue
      saved[field] = fresh[field]
      values[field] = fresh[field]
    }
  }

  return { values, states, set, accept }
}
