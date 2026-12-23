import { HOLDING_REGION_SLUG } from '../../../utils/geo'
import prisma from '../../../utils/prisma'
import { normalizeTownKey } from '../../../services/regions/town-key'
import { planTownReassign } from '../../../services/regions/reassign-plan'
import { createPrismaRegionStore } from '../../../services/regions/store'

// Admins only: moving a town takes its venues and events with it, across the
// hidden/public line if the regions differ
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (session?.user?.role !== 'ADMIN') {
    throw createError({ statusCode: 403, message: 'Admin access required' })
  }

  const id = getRouterParam(event, 'id')!
  const { regionId } = await readBody<{ regionId?: string }>(event)
  if (!regionId) throw createError({ statusCode: 400, message: 'regionId is required' })

  const town = await prisma.regionTown.findUnique({ where: { id } })
  if (!town) throw createError({ statusCode: 404, message: 'Town not found' })
  const target = await prisma.region.findUnique({ where: { id: regionId }, select: { id: true, slug: true } })
  if (!target) throw createError({ statusCode: 400, message: 'Unknown region' })
  if (target.slug === HOLDING_REGION_SLUG) throw createError({ statusCode: 400, message: 'Cannot assign a town to the holding region' })

  const candidates = await prisma.venue.findMany({ select: { id: true, name: true, slug: true, city: true, state: true, regionId: true } })
  const venues = candidates.filter(v => normalizeTownKey(v.city, v.state) === town.townKey && v.regionId !== regionId)
  const targetSlugs = new Set(candidates.filter(v => v.regionId === regionId).map(v => v.slug))
  const plan = planTownReassign({ venues, targetSlugs })
  if (!plan.ok) {
    throw createError({ statusCode: 409, message: `Slug already used in target region by: ${plan.conflicts.join(', ')}. Rename one venue first.` })
  }

  const venueIds = venues.map(v => v.id)
  // Events held at a named place in this town, with no venue, move with it
  const placed = await prisma.event.findMany({
    where: { venueId: null, regionId: town.regionId, locationCity: { not: null } },
    select: { id: true, locationCity: true, locationState: true },
  })
  const placedIds = placed.filter(e => normalizeTownKey(e.locationCity, e.locationState) === town.townKey).map(e => e.id)
  await prisma.$transaction([
    prisma.regionTown.update({ where: { id }, data: { regionId, source: 'ADMIN' } }),
    prisma.venue.updateMany({ where: { id: { in: venueIds } }, data: { regionId } }),
    prisma.event.updateMany({ where: { venueId: { in: venueIds } }, data: { regionId } }),
    prisma.event.updateMany({ where: { id: { in: placedIds } }, data: { regionId } }),
  ])
  await createPrismaRegionStore(prisma).recomputeRegionStats([town.regionId, regionId])
  return { success: true, movedVenues: venueIds.length }
})
