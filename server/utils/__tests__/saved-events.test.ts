import { describe, it, expect } from 'vitest'
import { savedEventsCondition } from '../saved-events'

describe('savedEventsCondition', () => {
  it('adds nothing when the list is not of saved events', () => {
    expect(savedEventsCondition(undefined, 'u1')).toBeNull()
    expect(savedEventsCondition('recommended', 'u1')).toBeNull()
  })

  it('keeps a signed-in visitor to the events they marked', () => {
    expect(savedEventsCondition('all', 'u1')).toEqual({ userAttendance: { some: { userId: 'u1' } } })
    expect(savedEventsCondition('going', 'u1')).toEqual({ userAttendance: { some: { userId: 'u1', status: 'GOING' } } })
    expect(savedEventsCondition('interested', 'u1')).toEqual({ userAttendance: { some: { userId: 'u1', status: 'INTERESTED' } } })
  })

  it('lists nothing for a visitor who is not signed in, rather than every event', () => {
    expect(savedEventsCondition('going', undefined)).toEqual({ id: { in: [] } })
  })

  it('lists nothing for a choice it does not know, rather than failing', () => {
    expect(savedEventsCondition('maybe', 'u1')).toEqual({ id: { in: [] } })
    for (const inherited of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(savedEventsCondition(inherited, 'u1')).toEqual({ id: { in: [] } })
    }
  })
})
