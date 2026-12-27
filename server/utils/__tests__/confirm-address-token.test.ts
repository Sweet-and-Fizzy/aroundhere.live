import { describe, expect, it } from 'vitest'
import { confirmTokenUser, createConfirmToken, isConfirmToken } from '../confirm-address-token'
import { createUnsubscribeToken } from '../unsubscribe-token'

const secret = 'a-secret'
const now = new Date('2026-12-27T12:00:00Z')
const user = { id: 'u1', email: 'someone@example.com' }
const later = (hours: number) => new Date(now.getTime() + hours * 3600_000)

describe('the link that confirms an address', () => {
  it('works for a day, for the account and address it was made for', () => {
    const token = createConfirmToken(user, secret, now)
    expect(confirmTokenUser(token)).toBe('u1')
    expect(isConfirmToken(token, user, secret, later(23))).toBe(true)
    expect(isConfirmToken(token, user, secret, later(25))).toBe(false)
    expect(isConfirmToken(token, { ...user, email: 'new@example.com' }, secret, now)).toBe(false)
    expect(isConfirmToken(token, { ...user, id: 'u2' }, secret, now)).toBe(false)
  })

  it('does not carry the address where others could read it', () => {
    expect(createConfirmToken(user, secret, now)).not.toContain('someone')
  })

  it('cannot be given a longer life', () => {
    const [id, , signature] = createConfirmToken(user, secret, now).split('.')
    expect(isConfirmToken(`${id}.${later(999).getTime()}.${signature}`, user, secret, now)).toBe(false)
  })

  it('is refused when malformed, unsigned or made for something else', () => {
    for (const token of ['', 'u1', 'u1.1.', '..', createUnsubscribeToken('u1', secret)]) {
      expect(isConfirmToken(token, user, secret, now)).toBe(false)
    }
    expect(isConfirmToken(createConfirmToken(user, secret, now), user, '', now)).toBe(false)
  })
})
