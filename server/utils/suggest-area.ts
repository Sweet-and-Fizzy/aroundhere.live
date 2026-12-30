import { getHeader, type H3Event } from 'h3'
import type { PrismaClient } from '@prisma/client'
import { findNearestRegion } from './find-nearest-region'
import { haversineDistance, HOLDING_REGION_SLUG } from './geo'

const MAX_MILES = 100
// Phones and home internet are often placed in the nearest big city, so an event's
// area is believed over it from further off: Boston to the Berkshires is about 112
// miles. Northampton to Brooklyn is about 131, and is somewhere else.
const EVENT_MAX_MILES = 120

export interface AreaNearVisitor {
  /** It is known roughly where the visitor is, near an area or not */
  located: boolean
  region: { id: string; name: string; slug: string } | null
}

/**
 * Roughly where this visitor is, from the headers Cloudflare adds to each
 * request ("Add visitor location headers", under Rules > Settings). Nothing is
 * looked up, so it costs nothing however often it is asked, bots included.
 * Someone can send false ones, which only changes what they see themselves.
 */
function visitorLocation(event: H3Event): { lat: number; lng: number } | null {
  const lat = parseFloat(getHeader(event, 'cf-iplatitude') ?? '')
  const lng = parseFloat(getHeader(event, 'cf-iplongitude') ?? '')
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return null
  // A point in the sea off Africa, given for addresses with no location
  if (lat === 0 && lng === 0) return null
  return { lat, lng }
}

/** The public area of an event anyone may open, by the event's slug. */
async function areaOfEvent(prisma: PrismaClient, slug: string) {
  const found = await prisma.event.findFirst({
    where: { slug, reviewStatus: 'APPROVED', region: { isActive: true, isPublic: true, slug: { not: HOLDING_REGION_SLUG } } },
    select: { region: { select: { id: true, name: true, slug: true, centroidLat: true, centroidLng: true } } },
  })
  return found?.region ?? null
}

/**
 * The public area nearest this visitor, if any is near. It is only a guess:
 * nothing is saved to an account until the person confirms it. Never throws,
 * so a location problem can't break a page.
 *
 * Someone whose first page is an event (`openedEvent`, its slug) is taken to be
 * in that event's area, unless they seem to be too far from it.
 */
export async function areaNearVisitor(prisma: PrismaClient, event: H3Event, openedEvent?: string): Promise<AreaNearVisitor> {
  try {
    const location = visitorLocation(event)
    const opened = openedEvent ? await areaOfEvent(prisma, openedEvent) : null
    if (opened) {
      const { id, name, slug, centroidLat, centroidLng } = opened
      const near = !location || (centroidLat !== null && centroidLng !== null
        && haversineDistance(location.lat, location.lng, centroidLat, centroidLng) <= EVENT_MAX_MILES)
      if (near) return { located: !!location, region: { id, name, slug } }
    }
    if (!location) return { located: false, region: null }

    const nearest = await findNearestRegion(prisma, location.lat, location.lng)
    if (!nearest || nearest.distance > MAX_MILES) return { located: true, region: null }

    const { id, name, slug } = nearest.region
    return { located: true, region: { id, name, slug } }
  } catch (error) {
    console.error('Failed to find the area near a visitor:', error)
    return { located: false, region: null }
  }
}
