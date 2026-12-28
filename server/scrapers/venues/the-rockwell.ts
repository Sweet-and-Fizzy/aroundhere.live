import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * The Rockwell, Somerville, MA. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 *
 * About a third of the calendar is music; the rest is theater, comedy and classes.
 */

export const theRockwellConfig: TribeScraperConfig = {
  id: 'the-rockwell',
  name: 'The Rockwell',
  venueSlug: 'the-rockwell',
  url: 'https://therockwell.org/calendar/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  siteUrl: 'https://therockwell.org',
}

export class TheRockwellScraper extends TribeEventsScraper {
  constructor() {
    super(theRockwellConfig)
  }
}
