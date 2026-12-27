// The picks shown beside what a person likes. Most changes need the account's
// profile recalculated before the picks are asked for; a change of venue does
// not. Quick changes in a row end in one request for picks.
import { keepLatest, type Latest } from './keepLatest'

export interface LikesPreview<T> extends Omit<Latest<T>, 'refresh'> {
  refresh: (recalculate: boolean) => Promise<void>
}

export function likesPreview<T>(recalculate: () => Promise<unknown>, load: () => Promise<T>): LikesPreview<T> {
  // A recalculation asked for and not yet finished by the newest request
  let owed = false
  let asked = 0

  const { value, updating, failed, refresh } = keepLatest(async () => {
    const id = ++asked
    if (owed) {
      await recalculate()
      // Overtaken while waiting: the newer request does the rest
      if (id !== asked) throw new Error('overtaken')
      owed = false
    }
    return load()
  })

  return {
    value,
    updating,
    failed,
    refresh(needsRecalculating) {
      if (needsRecalculating) owed = true
      return refresh()
    },
  }
}

/** Picks come best match first; the list is laid out by day, so it needs them by date */
export function inDateOrder<E extends { startsAt: string | Date }>(events: E[]): E[] {
  return [...events].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
}
