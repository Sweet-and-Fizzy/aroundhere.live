/**
 * The public area nearest this visitor, for a first visit
 * GET /api/regions/here
 */

import prisma from '../../utils/prisma'
import { areaNearVisitor } from '../../utils/suggest-area'

export default defineEventHandler(async (event) => {
  // The answer is this visitor's alone
  setHeader(event, 'Cache-Control', 'private, no-store')
  return areaNearVisitor(prisma, event)
})
