import { describe, expect, it, vi } from 'vitest'
import { settingSaver } from '../accountSettings'

const no = () => Promise.reject(new Error('no'))

describe('saving a setting as it changes', () => {
  it('sends only what changed, so an open page cannot undo an unsubscribe', async () => {
    const save = vi.fn().mockResolvedValue({})
    const s = settingSaver({ enableRecommendations: true, regionId: 'pv' }, save)
    expect(await s.set('regionId', 'boston')).toBe(true)
    expect(save.mock.calls).toEqual([[{ regionId: 'boston' }]])
    expect(s.states).toEqual({ enableRecommendations: 'idle', regionId: 'saved' })
  })

  it('shows the change at once, before the save finishes', () => {
    const s = settingSaver({ on: true }, () => new Promise(() => {}))
    void s.set('on', false)
    expect(s.values.on).toBe(false)
    expect(s.states.on).toBe('saving')
  })

  it('puts the field back when the save fails', async () => {
    const s = settingSaver({ on: true }, no)
    expect(await s.set('on', false)).toBe(false)
    expect(s.values.on).toBe(true)
    expect(s.states.on).toBe('failed')
  })

  it('saves quick changes one after another, ending on the last', async () => {
    const order: unknown[] = []
    const s = settingSaver({ on: true }, async (c) => { order.push(c.on) })
    await Promise.all([s.set('on', false), s.set('on', true)])
    expect(order).toEqual([false, true])
    expect(s.values.on).toBe(true)
  })

  it('does not put back a field changed again after the failed save', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue({})
    const s = settingSaver({ area: 'a' }, save)
    await Promise.all([s.set('area', 'b'), s.set('area', 'c')])
    expect(s.values.area).toBe('c')
    expect(s.states.area).toBe('saved')
  })

  it('goes back to what is saved, not to an earlier change that failed too', async () => {
    const s = settingSaver({ area: 'a' }, no)
    await Promise.all([s.set('area', 'b'), s.set('area', 'c')])
    expect(s.values.area).toBe('a')
  })

  it('says which setting failed, not the one changed last', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue({})
    const s = settingSaver({ email: true, alerts: true }, save)
    await Promise.all([s.set('email', false), s.set('alerts', false)])
    expect(s.values).toEqual({ email: true, alerts: false })
    expect(s.states).toEqual({ email: 'failed', alerts: 'saved' })
  })
})

describe('taking in what the account has now', () => {
  it('shows a setting changed elsewhere', () => {
    const s = settingSaver({ email: true, area: 'a' }, no)
    s.accept({ email: false, area: 'a' })
    expect(s.values.email).toBe(false)
  })

  it('leaves a change still being saved alone, and goes back to it no further than the account', async () => {
    let fail: (e: Error) => void = () => {}
    const s = settingSaver({ email: true, area: 'a' }, () => new Promise((_, reject) => { fail = reject }))
    const saving = s.set('email', false)
    await Promise.resolve()
    s.accept({ email: true, area: 'b' })
    expect(s.values).toEqual({ email: false, area: 'b' })
    fail(new Error('no'))
    await saving
    expect(s.values.email).toBe(true)
  })
})
