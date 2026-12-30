/**
 * The public area nearest this visitor, for a first visit
 * GET /api/regions/here
 * event: the slug of the event they opened, when that is their first page
 */

import prisma from '../../utils/prisma'
import { areaNearVisitor } from '../../utils/suggest-area'

export default defineEventHandler(async (event) => {
  // The answer is this visitor's alone
  setHeader(event, 'Cache-Control', 'private, no-store')
  const { event: opened } = getQuery(event)
  return areaNearVisitor(prisma, event, typeof opened === 'string' && opened ? opened : undefined)
})
