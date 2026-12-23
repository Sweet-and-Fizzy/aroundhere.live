/** The address a venue's page would have, from its name */
export function venueSlugBase(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'venue'
}

interface VenueLookup {
  venue: { findUnique(args: { where: { slug: string } }): Promise<unknown> }
}

/**
 * An address no venue on the site has yet. Addresses are unique across every
 * region, so /venues/the-drake can only ever mean one place.
 */
export async function freeVenueSlug(db: VenueLookup, base: string): Promise<string> {
  if (!await db.venue.findUnique({ where: { slug: base } })) return base
  let n = 2
  while (await db.venue.findUnique({ where: { slug: `${base}-${n}` } })) n++
  return `${base}-${n}`
}
