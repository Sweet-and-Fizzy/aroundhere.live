import { describe, expect, it, vi } from 'vitest'
import { keepLatest } from '../keepLatest'

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: Error) => void
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

describe('keeping the latest answer', () => {
  it('never lets an older answer replace a newer one', async () => {
    const older = deferred<string>(), newer = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const k = keepLatest<string>(load)
    const first = k.refresh(), second = k.refresh()
    newer.resolve('new')
    await second
    older.resolve('old')
    await first
    expect(k.value.value).toBe('new')
    expect(k.updating.value).toBe(false)
  })

  it('keeps the last answer while asking again', async () => {
    const next = deferred<string>()
    const k = keepLatest<string>(vi.fn().mockResolvedValueOnce('a').mockReturnValueOnce(next.promise))
    await k.refresh()
    void k.refresh()
    expect([k.value.value, k.updating.value]).toEqual(['a', true])
  })

  it('keeps the last answer and says so when asking fails, until one works', async () => {
    const k = keepLatest<string>(vi.fn().mockResolvedValueOnce('a').mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce('b'))
    await k.refresh()
    await k.refresh()
    expect([k.value.value, k.failed.value, k.updating.value]).toEqual(['a', true, false])
    await k.refresh()
    expect([k.value.value, k.failed.value]).toEqual(['b', false])
  })
})
