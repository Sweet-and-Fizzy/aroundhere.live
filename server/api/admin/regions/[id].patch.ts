import { HOLDING_REGION_SLUG } from '../../../utils/geo'
import prisma from '../../../utils/prisma'

/**
 * Make a region public or hidden
 * PATCH /api/admin/regions/:id  { isPublic: boolean }
 * Admins only: this decides what every visitor can see.
 */
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (session?.user?.role !== 'ADMIN') {
    throw createError({ statusCode: 403, message: 'Admin access required' })
  }

  const id = getRouterParam(event, 'id')!
  const body = await readBody<{ isPublic?: unknown }>(event)
  if (typeof body?.isPublic !== 'boolean') {
    throw createError({ statusCode: 400, message: 'isPublic must be true or false' })
  }

  const region = await prisma.region.findUnique({ where: { id }, select: { id: true, slug: true } })
  if (!region) throw createError({ statusCode: 404, message: 'Region not found' })
  if (region.slug === HOLDING_REGION_SLUG && body.isPublic) {
    throw createError({ statusCode: 400, message: 'The holding region cannot be made public' })
  }

  return prisma.region.update({ where: { id }, data: { isPublic: body.isPublic }, select: { id: true, isPublic: true } })
})
