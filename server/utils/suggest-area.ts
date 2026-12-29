import { getHeader, type H3Event } from 'h3'
import type { PrismaClient } from '@prisma/client'
import { findNearestRegion } from './find-nearest-region'

const MAX_MILES = 100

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

/**
 * The public area nearest this visitor, if any is near. It is only a guess:
 * nothing is saved to an account until the person confirms it. Never throws,
 * so a location problem can't break a page.
 */
export async function areaNearVisitor(prisma: PrismaClient, event: H3Event): Promise<AreaNearVisitor> {
  try {
    const location = visitorLocation(event)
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
