import { isIP } from 'node:net'
import { getRequestIP, type H3Event } from 'h3'
import type { PrismaClient } from '@prisma/client'
import { getLocationFromIp } from '../services/ip-geolocation'
import { findNearestRegion } from './find-nearest-region'
import { checkRateLimit } from './rate-limit'

const MAX_SUGGESTION_MILES = 100
const REMEMBER_MS = 24 * 60 * 60 * 1000
const MAX_REMEMBERED = 5000
const HOUR_MS = 60 * 60 * 1000
const MAX_LOOKUPS_PER_ACCOUNT_PER_HOUR = 30
const MAX_LOOKUPS_PER_IP_PER_HOUR = 60

type Location = { lat: number; lng: number } | null

// Where each address was last found, so asking again makes no new lookup
const located = new Map<string, { at: number; location: Location }>()

export function clearSuggestionCache(): void {
  located.clear()
}

async function locate(ip: string, userId: string | undefined): Promise<Location> {
  const known = located.get(ip)
  if (known && Date.now() - known.at < REMEMBER_MS) return known.location

  // Only a new lookup counts against the limits. Over them there is simply no
  // suggestion this time, and nothing is remembered for the address.
  const allowed = (!userId || checkRateLimit(`area-lookup:user:${userId}`, MAX_LOOKUPS_PER_ACCOUNT_PER_HOUR, HOUR_MS))
    && checkRateLimit(`area-lookup:ip:${ip}`, MAX_LOOKUPS_PER_IP_PER_HOUR, HOUR_MS)
  if (!allowed) return null

  const found = await getLocationFromIp(ip)
  const location = found ? { lat: found.lat, lng: found.lng } : null
  if (located.size >= MAX_REMEMBERED) located.clear()
  located.set(ip, { at: Date.now(), location })
  return location
}

/**
 * The public area nearest this visitor, to offer on "Choose your area". It is
 * only a suggestion: nothing is saved until the person confirms it. Never
 * throws, so a location problem can't break the step.
 */
export async function suggestAreaFromRequest(
  prisma: PrismaClient,
  event: H3Event,
  who: { userId?: string } = {},
): Promise<{ id: string; name: string; slug: string } | null> {
  try {
    // The same reading of the caller's address as the rate limiters use
    const ip = getRequestIP(event, { xForwardedFor: true })
    if (!ip || !isIP(ip)) return null

    const location = await locate(ip, who.userId)
    if (!location) return null

    const nearest = await findNearestRegion(prisma, location.lat, location.lng)
    if (!nearest || nearest.distance > MAX_SUGGESTION_MILES) return null

    const { id, name, slug } = nearest.region
    return { id, name, slug }
  } catch (error) {
    console.error('Failed to suggest an area from IP:', error)
    return null
  }
}
