import { describe, it, expect } from 'vitest'
import { canShowHeldListing } from '../heldListing'

describe('who is offered "Show this event" on a held listing', () => {
  it.each(['ADMIN', 'MODERATOR'])('offers it to role %s when the listing is held', (role) => {
    expect(canShowHeldListing(role, 'FLAGGED')).toBe(true)
  })

  it.each(['USER', '', null, undefined])('never offers it to role %j', (role) => {
    expect(canShowHeldListing(role, 'FLAGGED')).toBe(false)
  })

  it.each(['APPROVED', 'PENDING', 'REJECTED', null, undefined])('does not offer it when the status is %j', (status) => {
    expect(canShowHeldListing('ADMIN', status)).toBe(false)
  })
})
