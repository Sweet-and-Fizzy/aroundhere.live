import { describe, expect, it } from 'vitest'
import { scraperToRun } from '../venueScraper'

const builtIn = new Set(['infinity'])
const attached = (isActive: boolean) => ({ id: 'source-1', isActive })

describe('scraperToRun', () => {
  it('runs the scraper attached to the venue while it is on', () => {
    expect(scraperToRun({ slug: 'cafe', scraper: attached(true) }, builtIn)).toBe('attached')
    expect(scraperToRun({ slug: 'infinity', scraper: attached(true) }, builtIn)).toBe('attached')
  })

  it('runs the built-in one when the attached one has been switched off', () => {
    expect(scraperToRun({ slug: 'infinity', scraper: attached(false) }, builtIn)).toBe('built-in')
  })

  it('runs the built-in one when nothing is attached', () => {
    expect(scraperToRun({ slug: 'infinity', scraper: null }, builtIn)).toBe('built-in')
  })

  it('still runs a switched-off one by hand when there is no other', () => {
    expect(scraperToRun({ slug: 'cafe', scraper: attached(false) }, builtIn)).toBe('attached')
  })

  it('has nothing to run for a venue without a scraper', () => {
    expect(scraperToRun({ slug: 'cafe', scraper: null }, builtIn)).toBeNull()
  })
})
