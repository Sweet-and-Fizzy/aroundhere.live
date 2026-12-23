/**
 * Get available regions
 * GET /api/regions
 */

import prisma from '../utils/prisma'
import { HOLDING_REGION_SLUG } from '../utils/geo'
import { regionAccess } from '../utils/region-visibility'

export default defineEventHandler(async (event) => {
  const access = await regionAccess(event)
  const regions = await prisma.region.findMany({
    where: {
      isActive: true,
      slug: { not: HOLDING_REGION_SLUG },
      ...access.region,
    },
    select: {
      id: true,
      name: true,
      slug: true,
      timezone: true,
      // Always true for visitors; lets admins tell hidden regions apart
      isPublic: true,
    },
    orderBy: {
      name: 'asc',
    },
  })

  return {
    regions,
  }
})
