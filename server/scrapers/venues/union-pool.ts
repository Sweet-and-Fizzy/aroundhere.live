import { DiceVenueScraper, type DiceScraperConfig } from '../platforms/dice'

/**
 * Union Pool, Brooklyn, NY. Tickets through DICE; see platforms/dice.ts.
 */

export const unionPoolConfig: DiceScraperConfig = {
  id: 'union-pool',
  name: 'Union Pool',
  venueSlug: 'union-pool',
  url: 'https://dice.fm/venue/union-pool-nbvl',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export class UnionPoolScraper extends DiceVenueScraper {
  constructor() {
    super(unionPoolConfig)
  }
}
