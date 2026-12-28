import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * Webster Hall, New York, NY. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 */

export const websterHallConfig: AegScraperConfig = {
  id: 'webster-hall',
  name: 'Webster Hall',
  venueSlug: 'webster-hall',
  url: 'https://www.websterhall.com/shows',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/events/85/events.json',
  aegVenueId: '101385',
}

export class WebsterHallScraper extends AegScraper {
  constructor() {
    super(websterHallConfig)
  }
}
