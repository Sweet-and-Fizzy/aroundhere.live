import type { PrismaClient, SpotifyMatchStatus } from '@prisma/client'
import { slugify } from './html'

interface KnownArtist {
  id: string
  slug: string
  spotifyMatchStatus: SpotifyMatchStatus
}

/**
 * Slugs the same act may already be saved under: "The Buddy McEarns Band" and
 * "Buddy McEarns & Friends" are both Buddy McEarns to someone following them.
 */
export function artistSlugVariants(name: string): string[] {
  const slug = slugify(name)
  const unaccented = slugify(name.normalize('NFKD').replace(/\p{M}/gu, ''))
  const base = unaccented.replace(/^the-/, '')
  const core = base.replace(/-(band|duo|trio|quartet|quintet|(and-)?friends)$/, '')

  // "The Band" is a name, not a band called "The"
  const bases = /^(band|duo|trio|quartet|quintet|friends)$/.test(base) ? [] : [base, core]
  return [...new Set([slug, unaccented, ...bases.flatMap(b => [b, `the-${b}`])])].filter(s => s.length >= 2)
}

/** The saved artist to use for a name: a verified one first, then the closest spelling. */
export function pickKnownArtist<T extends KnownArtist>(name: string, candidates: T[]): T | undefined {
  const variants = artistSlugVariants(name)
  const matches = variants.flatMap(slug => candidates.filter(artist => artist.slug === slug))
  return matches.find(artist => artist.spotifyMatchStatus === 'VERIFIED') ?? matches[0]
}

/**
 * Link an event to its performers in billing order, creating artists as needed.
 * An event that already has artists is left alone: events can be classified more
 * than once, and the lineup may have been entered or corrected by hand.
 */
export async function linkArtists(
  prisma: PrismaClient,
  eventId: string,
  names: string[]
): Promise<void> {
  if (names.length === 0) return
  if ((await prisma.eventArtist.count({ where: { eventId } })) > 0) return

  const linked = new Set<string>()
  for (const [i, name] of names.entries()) {
    const slug = slugify(name)
    if (slug.length < 2) continue

    try {
      const known = await prisma.artist.findMany({
        where: { slug: { in: artistSlugVariants(name) } },
        select: { id: true, slug: true, spotifyMatchStatus: true },
      })
      const artist =
        pickKnownArtist(name, known) ??
        (await prisma.artist.create({ data: { name, slug, spotifyMatchStatus: 'PENDING' } }))
      if (linked.has(artist.id)) continue
      await prisma.eventArtist.create({ data: { eventId, artistId: artist.id, order: i + 1 } })
      linked.add(artist.id)
    } catch (error) {
      console.error(`[Artists] Failed to link "${name}" to event ${eventId}:`, error)
    }
  }
}
