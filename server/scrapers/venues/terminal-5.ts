import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * Terminal 5, New York, NY. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 *
 * Only in the combined Bowery Presents feed.
 */

export const terminal5Config: AegScraperConfig = {
  id: 'terminal-5',
  name: 'Terminal 5',
  venueSlug: 'terminal-5',
  url: 'https://www.bowerypresents.com/shows/terminal-5/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/resources/8/events/7301mbln09/events.json',
  aegVenueId: '125705',
}

export class Terminal5Scraper extends AegScraper {
  constructor() {
    super(terminal5Config)
  }
}
