/**
 * GET /api/user/area-choices
 * What "Choose your area" offers: the public areas, which of them is the
 * account's own, the one nearest the person as a suggestion, and whether the
 * account gets the weekly email and has confirmed its address. The list is
 * public areas only for everyone, admins included, so the step always ends
 * with an area that email and picks can use. Nothing is saved here; the
 * choice is saved by PUT /api/user/preferences.
 */
import prisma from '../../utils/prisma'
import { AREA_SELECT, USABLE_AREA, usableArea } from '../../utils/account-area'
import { CONFIRM_LINK_LIFETIME_MS } from '../../utils/confirm-address-token'
import { PUBLIC_ONLY } from '../../utils/region-visibility'
import { suggestAreaFromRequest } from '../../utils/suggest-area'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Authentication required',
    })
  }

  const userId = session.user.id as string

  const [areas, account, suggested] = await Promise.all([
    prisma.region.findMany({
      // Public only, whoever asks: PUBLIC_ONLY and never the caller's own access
      where: { ...USABLE_AREA, ...PUBLIC_ONLY.region },
      select: { id: true, name: true, slug: true, timezone: true },
      orderBy: { name: 'asc' },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { enableRecommendations: true, emailVerified: true, authMethods: true, createdAt: true, region: { select: AREA_SELECT } },
    }),
    // Limited and remembered inside; the list itself always loads
    suggestAreaFromRequest(prisma, event, { userId }),
  ])

  const current = usableArea(account?.region)
  const offered = new Set(areas.map(area => area.id))
  return {
    areas,
    currentId: current && offered.has(current.id) ? current.id : null,
    suggestedId: suggested && offered.has(suggested.id) ? suggested.id : null,
    weeklyEmail: account?.enableRecommendations ?? false,
    // The weekly email only goes to a confirmed address
    emailVerified: account?.emailVerified ?? false,
    // A password sign-up is sent the link at once, and it lasts a day
    confirmLinkSent: !!account && !account.emailVerified && !!account.authMethods?.includes('password')
      && Date.now() - account.createdAt.getTime() < CONFIRM_LINK_LIFETIME_MS,
  }
})
