import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * Lizard Lounge, Cambridge, MA. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 */

export const lizardLoungeConfig: TribeScraperConfig = {
  id: 'lizard-lounge',
  name: 'Lizard Lounge',
  venueSlug: 'lizard-lounge',
  url: 'https://lizardloungeclub.com/calendar/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // Every page says "Lizard Lounge is a 21+ club"
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
  siteUrl: 'https://lizardloungeclub.com',
  // The club posts its dark nights as listings
  skipTitle: /^\s*no events? tonight\b/i,
}

export class LizardLoungeScraper extends TribeEventsScraper {
  constructor() {
    super(lizardLoungeConfig)
  }
}
