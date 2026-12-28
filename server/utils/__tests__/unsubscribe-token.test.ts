import { createHmac } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { createUnsubscribeToken, verifyUnsubscribeToken } from '../unsubscribe-token'

describe('unsubscribe tokens', () => {
  it('round-trips a user id, for the weekly email unless told otherwise', () => {
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's'), 's')).toEqual({ userId: 'u1', kind: 'weekly' })
  })

  it('round-trips which kind of mail the link is for', () => {
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's', 'artist-alerts'), 's')).toEqual({ userId: 'u1', kind: 'artist-alerts' })
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's', 'weekly'), 's')).toEqual({ userId: 'u1', kind: 'weekly' })
  })

  it('still reads a link from a weekly email sent before links said what they were for', () => {
    const old = `u1.${createHmac('sha256', 's').update('u1').digest('hex')}`
    expect(verifyUnsubscribeToken(old, 's')).toEqual({ userId: 'u1', kind: 'weekly' })
    expect(createUnsubscribeToken('u1', 's')).toBe(old)
  })

  it('rejects a link whose kind was changed', () => {
    const weekly = createUnsubscribeToken('u1', 's')
    const signature = weekly.slice(weekly.lastIndexOf('.') + 1)
    expect(verifyUnsubscribeToken(`u1.artist-alerts.${signature}`, 's')).toBeNull()

    const alerts = createUnsubscribeToken('u1', 's', 'artist-alerts')
    expect(verifyUnsubscribeToken(alerts.replace('.artist-alerts.', '.'), 's')).toBeNull()
    expect(verifyUnsubscribeToken(alerts.replace('.artist-alerts.', '.weekly.'), 's')).toBeNull()
  })

  it('rejects a tampered id', () => {
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's').replace('u1', 'u2'), 's')).toBeNull()
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's', 'artist-alerts').replace('u1', 'u2'), 's')).toBeNull()
  })

  it('rejects a token signed with another secret', () => {
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's'), 'other')).toBeNull()
    expect(verifyUnsubscribeToken(createUnsubscribeToken('u1', 's', 'artist-alerts'), 'other')).toBeNull()
  })

  it('rejects junk without throwing', () => {
    expect(verifyUnsubscribeToken('junk', 's')).toBeNull()
    expect(verifyUnsubscribeToken('', 's')).toBeNull()
    expect(verifyUnsubscribeToken('u1.abc', 's')).toBeNull()
    expect(verifyUnsubscribeToken('u1.artist-alerts.abc', 's')).toBeNull()
    expect(verifyUnsubscribeToken('.artist-alerts.abc', 's')).toBeNull()
  })

  it('refuses to work without a secret', () => {
    expect(() => createUnsubscribeToken('u1', '')).toThrow()
    expect(() => createUnsubscribeToken('u1', '', 'artist-alerts')).toThrow()
    expect(verifyUnsubscribeToken('u1.abc', '')).toBeNull()
    expect(verifyUnsubscribeToken('u1.artist-alerts.abc', '')).toBeNull()
    const unsigned = (text: string) => createHmac('sha256', '').update(text).digest('hex')
    expect(verifyUnsubscribeToken(`u1.${unsigned('u1')}`, '')).toBeNull()
    expect(verifyUnsubscribeToken(`u1.artist-alerts.${unsigned('artist-alerts\nu1')}`, '')).toBeNull()
  })

  it('rejects a link that names a kind but no account', () => {
    const signature = createHmac('sha256', 's').update('artist-alerts\n').digest('hex')
    expect(verifyUnsubscribeToken(`.artist-alerts.${signature}`, 's')).toBeNull()
  })
})
