import type { Prisma } from '@prisma/client'

const SAVED_STATUS: Record<string, 'INTERESTED' | 'GOING' | null> = {
  all: null,
  interested: 'INTERESTED',
  going: 'GOING',
}

// Matches no event: a saved-events list with no one signed in, or a choice we do not know
const NOTHING: Prisma.EventWhereInput = { id: { in: [] } }

/**
 * The events-list condition for ?myEvents=all|interested|going: the events this
 * visitor marked. myEvents=recommended (For you) is handled elsewhere.
 */
export function savedEventsCondition(myEvents: string | undefined, userId: string | undefined): Prisma.EventWhereInput | null {
  if (!myEvents || myEvents === 'recommended') return null
  // An own key only: `in` would also match constructor, toString and the like
  if (!userId || !Object.hasOwn(SAVED_STATUS, myEvents)) return NOTHING
  const status = SAVED_STATUS[myEvents]
  return { userAttendance: { some: { userId, ...(status && { status }) } } }
}
