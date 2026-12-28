/**
 * Which scraper the admin's venues page runs for a venue: the one attached to it
 * in the database, or the one built into the code. An attached one that has been
 * switched off was most likely replaced by the built-in one, and running it would
 * bring its mistakes back.
 */
export function scraperToRun(
  venue: { slug: string, scraper?: { isActive: boolean } | null },
  builtInSlugs: ReadonlySet<string>,
): 'attached' | 'built-in' | null {
  if (venue.scraper?.isActive) return 'attached'
  if (builtInSlugs.has(venue.slug)) return 'built-in'
  return venue.scraper ? 'attached' : null
}
