import { beforeEach, describe, expect, it, vi } from 'vitest'
import { replaceSavedPage } from '../savedPage'

const kept = new Map<string, string>()
const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) }
const reload = vi.fn()
const check = (current: string, latest: () => Promise<unknown>, more: Partial<Parameters<typeof replaceSavedPage>[0]> = {}) =>
  replaceSavedPage({ current, latest, page: '/', inUse: () => false, store: () => store, reload, ...more })

beforeEach(() => {
  kept.clear()
  reload.mockClear()
})

describe('a page the browser had saved', () => {
  it('is loaded again when the site has been updated since', async () => {
    await check('old', async () => ({ id: 'new' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('stays when it is the current one', async () => {
    await check('same', async () => ({ id: 'same' }))
    expect(reload).not.toHaveBeenCalled()
  })

  it('is loaded again only once for each update, so it can never go round and round', async () => {
    await check('old', async () => ({ id: 'new' }))
    await check('old', async () => ({ id: 'new' }))
    expect(reload).toHaveBeenCalledTimes(1)
    await check('old', async () => ({ id: 'newer' }))
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('stays when the site cannot be reached or answers with something else', async () => {
    await check('old', async () => { throw new Error('offline') })
    await check('old', async () => ({ error: true }))
    await check('old', async () => null)
    expect(reload).not.toHaveBeenCalled()
  })

  it('stays when the browser will not let us note the reload, which is what stops a loop', async () => {
    await check('old', async () => ({ id: 'new' }), { store: () => ({ ...store, setItem: () => { throw new Error('blocked') } }) })
    expect(reload).not.toHaveBeenCalled()
  })

  it('is replaced even after another saved page was, in the same tab', async () => {
    await check('old', async () => ({ id: 'new' }), { page: '/' })
    await check('old', async () => ({ id: 'new' }), { page: '/venues' })
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('stays once someone has started using it, and may still be replaced next time', async () => {
    await check('old', async () => ({ id: 'new' }), { inUse: () => true })
    expect(reload).not.toHaveBeenCalled()
    await check('old', async () => ({ id: 'new' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('stays when it is a sign-in or confirmation link, which may work only once', async () => {
    const latest = vi.fn(async () => ({ id: 'new' }))
    await check('old', latest, { page: '/auth/verify?token=x' })
    expect(latest).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect([...kept.keys()].join()).not.toContain('token')
  })
})
