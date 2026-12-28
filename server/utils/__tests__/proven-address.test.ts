import { describe, expect, it } from 'vitest'
import { provenAddress } from '../proven-address'

// Anyone can sign up with someone else's address and a password of their own.
// When the address's owner turns up, that password must stop working.
describe('an address proven by its owner', () => {
  it('drops a password set before that, a waiting change of address and the calendar key', () => {
    expect(provenAddress({ emailVerified: false, passwordHash: 'x', authMethods: ['password'] }))
      .toEqual({ emailVerified: true, passwordHash: null, authMethods: [], calendarFeedKey: null, loginTokens: { deleteMany: { email: { startsWith: 'change:' } } } })
  })

  it('keeps the password of an address already confirmed', () => {
    expect(provenAddress({ emailVerified: true, passwordHash: 'x', authMethods: ['password'] })).toEqual({})
  })

  it('only confirms an account with no password', () => {
    expect(provenAddress({ emailVerified: false, passwordHash: null, authMethods: ['magic_link'] })).toEqual({ emailVerified: true })
  })
})
