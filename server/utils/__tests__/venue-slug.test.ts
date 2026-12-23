import { describe, it, expect } from 'vitest'
import { venueSlugBase, freeVenueSlug } from '../venue-slug'

/** A site with these venue addresses taken, whatever region they are in */
const siteWith = (...taken: string[]) => ({
  venue: { findUnique: async ({ where }: { where: { slug: string } }) => (taken.includes(where.slug) ? { id: where.slug } : null) },
})

describe('venueSlugBase', () => {
  it('makes an address from the name', () => {
    expect(venueSlugBase('The Drake')).toBe('the-drake')
    expect(venueSlugBase("  Luthier's Co-op! ")).toBe('luthier-s-co-op')
  })

  it('has something to offer for a name with no letters or numbers', () => {
    expect(venueSlugBase('!!!')).toBe('venue')
  })
})

describe('freeVenueSlug', () => {
  it('keeps the address when nobody on the site has it', async () => {
    expect(await freeVenueSlug(siteWith('iron-horse'), 'the-drake')).toBe('the-drake')
  })

  it('numbers the address when a venue anywhere on the site has it', async () => {
    expect(await freeVenueSlug(siteWith('the-drake'), 'the-drake')).toBe('the-drake-2')
  })

  it('takes the next number still free', async () => {
    expect(await freeVenueSlug(siteWith('the-drake', 'the-drake-2', 'the-drake-3'), 'the-drake')).toBe('the-drake-4')
  })
})
