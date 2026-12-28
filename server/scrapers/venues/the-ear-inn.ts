import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * The Ear Inn, New York, NY. A Squarespace events page; see platforms/squarespace-list.ts.
 */

export const theEarInnConfig: SquarespaceListConfig = {
  id: 'the-ear-inn',
  name: 'The Ear Inn',
  venueSlug: 'the-ear-inn',
  url: 'https://www.theearinn.com/music-schedule',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class TheEarInnScraper extends SquarespaceListScraper {
  constructor() {
    super(theEarInnConfig)
  }
}
