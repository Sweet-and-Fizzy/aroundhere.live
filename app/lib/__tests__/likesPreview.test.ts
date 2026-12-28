import { describe, expect, it, vi } from 'vitest'
import { inDateOrder, likesPreview } from '../likesPreview'

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: Error) => void
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const tick = () => new Promise(r => setTimeout(r))

describe('the picks preview', () => {
  it('asks for picks only once they have been recalculated', async () => {
    const recalculated = deferred<void>()
    const load = vi.fn().mockResolvedValue(['a'])
    const p = likesPreview(() => recalculated.promise, load)
    const done = p.refresh(true)
    await tick()
    expect([load.mock.calls.length, p.updating.value]).toEqual([0, true])
    recalculated.resolve()
    await done
    expect(p.value.value).toEqual(['a'])
  })

  it('does not recalculate for a change picks do not need it for', async () => {
    const recalculate = vi.fn()
    const p = likesPreview(recalculate, async () => ['a'])
    await p.refresh(false)
    expect(recalculate).not.toHaveBeenCalled()
  })

  it('asks for picks once for several quick changes', async () => {
    const recalculated = deferred<void>()
    const load = vi.fn().mockResolvedValue(['a'])
    const p = likesPreview(() => recalculated.promise, load)
    const all = [p.refresh(true), p.refresh(true), p.refresh(true)]
    recalculated.resolve()
    await Promise.all(all)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('still recalculates when a plain change overtakes one that needed it', async () => {
    const recalculate = vi.fn(async () => {})
    const p = likesPreview(recalculate, async () => ['a'])
    await Promise.all([p.refresh(true), p.refresh(false)])
    expect(recalculate).toHaveBeenCalledTimes(2)
    await p.refresh(false)
    expect(recalculate).toHaveBeenCalledTimes(2)
  })

  it('recalculates on the next try after a failure', async () => {
    const recalculate = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined)
    const p = likesPreview(recalculate, async () => ['a'])
    await p.refresh(true)
    expect(p.failed.value).toBe(true)
    await p.refresh(false)
    expect([p.failed.value, p.value.value, recalculate.mock.calls.length]).toEqual([false, ['a'], 2])
  })
})

describe('the order picks are listed in', () => {
  it('is by date, not by how well they match', () => {
    const picks = [{ startsAt: '2026-12-31T00:00:00Z' }, { startsAt: '2026-12-30T00:00:00Z' }]
    expect(inDateOrder(picks).map(p => p.startsAt)).toEqual(['2026-12-30T00:00:00Z', '2026-12-31T00:00:00Z'])
    expect(picks[0]!.startsAt).toBe('2026-12-31T00:00:00Z')
  })
})
