import { DiceVenueScraper, type DiceScraperConfig } from '../platforms/dice'

/**
 * Sleepwalk, Brooklyn, NY. Tickets through DICE; see platforms/dice.ts.
 */

export const sleepwalkConfig: DiceScraperConfig = {
  id: 'sleepwalk',
  name: 'Sleepwalk',
  venueSlug: 'sleepwalk',
  url: 'https://dice.fm/venue/sleepwalk-dqgv',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export class SleepwalkScraper extends DiceVenueScraper {
  constructor() {
    super(sleepwalkConfig)
  }
}
