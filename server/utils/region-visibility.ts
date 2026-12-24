import type { Prisma, PrismaClient } from '@prisma/client'
import type { H3Event } from 'h3'

/**
 * A region is hidden until it is made public, and so is everything in it: its
 * venues, its events, and artists who only play there. Hidden means not found.
 * Admins and moderators see everything, so a new city can be built and checked
 * on the live site before anyone else can reach it.
 *
 * Every public read of a region, venue, event or artist takes its conditions
 * from here. Spread them into a where clause. For someone who sees everything
 * they are empty objects, and Prisma drops an empty object inside OR, so an OR
 * built from one matches nothing: branch on seesHidden instead. Mail, alerts and chat use PUBLIC_ONLY whoever they are for.
 */
export interface RegionAccess {
  seesHidden: boolean
  region: Prisma.RegionWhereInput
  venue: Prisma.VenueWhereInput
  event: Prisma.EventWhereInput
  artist: Prisma.ArtistWhereInput
}

export const PUBLIC_ONLY: RegionAccess = {
  seesHidden: false,
  region: { isPublic: true },
  venue: { region: { isPublic: true } },
  event: { region: { isPublic: true } },
  // An artist with no events at all (just added by hand) stays findable. One
  // with events needs an approved event in a public region, so a submission
  // awaiting review can't bring a hidden city's artist into view.
  artist: {
    OR: [
      { eventArtists: { none: {} } },
      { eventArtists: { some: { event: { reviewStatus: 'APPROVED', region: { isPublic: true } } } } },
    ],
  },
}

const EVERYTHING: RegionAccess = { seesHidden: true, region: {}, venue: {}, event: {}, artist: {} }

export function accessFor(role: string | null | undefined): RegionAccess {
  return role === 'ADMIN' || role === 'MODERATOR' ? EVERYTHING : PUBLIC_ONLY
}

/**
 * Access for whoever sent this request. A response that may hold hidden
 * regions is marked so no browser or proxy stores it; call this after setting
 * any cache headers.
 */
export async function regionAccess(event: H3Event): Promise<RegionAccess> {
  let role: string | undefined
  try {
    const session = await getUserSession(event)
    role = session?.user?.role as string | undefined
  } catch {
    role = undefined
  }
  const access = accessFor(role)
  if (access.seesHidden) setHeader(event, 'Cache-Control', 'private, no-store')
  return access
}

/**
 * The ids of the regions a request names by slug, among those this visitor may
 * see. A slug that is unknown or hidden from them is left out, so the result can
 * be empty: the caller must then find nothing, never everything.
 */
export async function visibleRegionIds(prisma: PrismaClient, slugs: string[], access: RegionAccess): Promise<string[]> {
  const regions = await prisma.region.findMany({
    where: { slug: { in: slugs }, ...access.region },
    select: { id: true },
  })
  return regions.map(region => region.id)
}
