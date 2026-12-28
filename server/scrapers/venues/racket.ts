import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * Racket, New York, NY. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 */

export const racketConfig: AegScraperConfig = {
  id: 'racket',
  name: 'Racket',
  venueSlug: 'racket',
  url: 'https://racketnyc.com/calendar/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/events/264/events.json',
  aegVenueId: '128735',
}

export class RacketScraper extends AegScraper {
  constructor() {
    super(racketConfig)
  }
}
