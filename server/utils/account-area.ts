import type { Prisma, PrismaClient } from '@prisma/client'
import { HOLDING_REGION_SLUG } from './geo'
import { accessFor } from './region-visibility'

/**
 * An account's area is the one region its owner chose. It decides what the
 * account is emailed and what is picked for it. A region that is hidden,
 * retired, or the holding region does not count: the account is then treated
 * as having no area, and is never given another area's events in its place.
 */
export const USABLE_AREA = { isActive: true, isPublic: true, slug: { not: HOLDING_REGION_SLUG } } satisfies Prisma.RegionWhereInput

export const AREA_SELECT = { id: true, name: true, slug: true, timezone: true, isActive: true, isPublic: true } as const

export type AccountArea = Prisma.RegionGetPayload<{ select: typeof AREA_SELECT }>

type AreaFlags = { slug: string; isActive: boolean; isPublic: boolean }

export function usableArea<T extends AreaFlags>(region: T | null | undefined): T | null {
  if (!region || !region.isActive || !region.isPublic || region.slug === HOLDING_REGION_SLUG) return null
  return region
}

/** What to read from an account to know every area it follows. */
export const FOLLOWED_AREAS_SELECT = {
  region: { select: AREA_SELECT },
  extraAreas: { select: { region: { select: AREA_SELECT } }, orderBy: { region: { name: 'asc' } } },
} as const

/**
 * Every area an account follows: its own first, then the others by name. Only
 * ones that can be used, and none at all without a usable area of its own.
 */
export function areasOf<T extends AreaFlags & { id: string }>(
  account: { region: T | null; extraAreas?: Array<{ region: T }> } | null | undefined,
): T[] {
  const own = usableArea(account?.region)
  if (!own) return []
  const others = (account?.extraAreas ?? []).map(extra => extra.region).filter(area => usableArea(area) && area.id !== own.id)
  return [own, ...others]
}

/** The areas an account follows (areasOf), read by its id. */
export async function accountAreas(prisma: PrismaClient, userId: string): Promise<AccountArea[]> {
  return areasOf(await prisma.user.findUnique({ where: { id: userId }, select: FOLLOWED_AREAS_SELECT }))
}

export async function accountArea(prisma: PrismaClient, userId: string): Promise<AccountArea | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { region: { select: AREA_SELECT } },
  })
  return usableArea(user?.region)
}

/**
 * Whether to ask this person to choose an area. Admins and moderators may sit
 * in a hidden region while they build it, so they are not asked again; mail
 * still goes by usableArea.
 */
export async function needsAreaStep(
  prisma: PrismaClient,
  user: { regionId: string | null; role?: string | null },
): Promise<boolean> {
  if (!user.regionId) return true
  const region = await prisma.region.findFirst({
    where: { id: user.regionId, isActive: true, slug: { not: HOLDING_REGION_SLUG }, ...accessFor(user.role).region },
    select: { id: true },
  })
  return !region
}

/**
 * The area chat keeps to. Someone signed in gets their account's own area,
 * whatever the page says: the page only knows where the map was last left.
 * With no usable area they get none, and chat asks them to choose. An admin
 * or moderator in that position (their account may sit in a hidden region
 * they are building) gets the public area on the page instead, or failing
 * that the site's first public area. A visitor who is not signed in gets the
 * area on the page, or none when the page names no public area.
 */
export async function chatArea(
  prisma: PrismaClient,
  who: { userId?: string; role?: string | null },
  pageAreaSlug: unknown,
): Promise<AccountArea | null> {
  let staff = false
  if (who.userId) {
    const own = await accountArea(prisma, who.userId)
    if (own) return own
    staff = accessFor(who.role).seesHidden
    if (!staff) return null
  }
  const onPage = typeof pageAreaSlug === 'string' && pageAreaSlug
    ? await prisma.region.findFirst({
        where: { slug: pageAreaSlug, isActive: true, isPublic: true, NOT: { slug: HOLDING_REGION_SLUG } },
        select: AREA_SELECT,
      })
    : null
  if (onPage || !staff) return onPage
  return prisma.region.findFirst({ where: USABLE_AREA, select: AREA_SELECT, orderBy: { createdAt: 'asc' } })
}

/**
 * The ids of the usable areas among those a request names, by slug or by id.
 * A hidden, retired, holding or unknown region is left out.
 */
export async function usableAreaIds(
  prisma: PrismaClient,
  named: { slugs?: string[]; id?: string },
): Promise<string[]> {
  const which = named.slugs?.length ? { slug: { in: named.slugs } } : named.id ? { id: named.id } : null
  if (!which) return []
  const areas = await prisma.region.findMany({ where: { AND: [USABLE_AREA, which] }, select: { id: true } })
  return areas.map(area => area.id)
}
