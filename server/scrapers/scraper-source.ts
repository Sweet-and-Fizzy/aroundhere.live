import type { PrismaClient, Source } from '@prisma/client'
import type { ScraperConfig } from './types'

/**
 * The source a scraper's events are saved under when it is run by hand: the one
 * the nightly run uses. Two sources for one scraper would list each event twice.
 */
export async function scraperSource(
  prisma: Pick<PrismaClient, 'source'>,
  config: ScraperConfig,
  venue: { id: string, name: string, slug: string },
): Promise<Source> {
  return await prisma.source.findUnique({ where: { slug: config.id } })
    // Runs by hand used to make their own
    ?? await prisma.source.findFirst({ where: { type: 'SCRAPER', slug: `${venue.slug}-hardcoded` } })
    ?? await prisma.source.create({
      data: {
        name: config.name,
        slug: config.id,
        type: 'SCRAPER',
        category: config.category || 'OTHER',
        priority: config.priority || 50,
        trustScore: 0.8,
        website: config.url,
      },
    })
}
