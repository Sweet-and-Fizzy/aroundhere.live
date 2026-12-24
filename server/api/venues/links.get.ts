import prisma from '../../utils/prisma'
import { publicVenueLinks } from '../../utils/venue-links'

/**
 * Links to every public venue page, grouped by area
 * GET /api/venues/links
 *
 * The same for everyone: it never includes a hidden area, whoever is signed in.
 */
export default defineEventHandler(async () => {
  return { groups: await publicVenueLinks(prisma) }
})
