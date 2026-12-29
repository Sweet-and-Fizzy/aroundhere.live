import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * Brooklyn Steel, Brooklyn, NY. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 *
 * Only in the combined Bowery Presents feed.
 */

export const brooklynSteelConfig: AegScraperConfig = {
  id: 'brooklyn-steel',
  name: 'Brooklyn Steel',
  venueSlug: 'brooklyn-steel',
  url: 'https://www.bowerypresents.com/venues/brooklyn-steel',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/resources/8/events/7301mbln09/events.json',
  aegVenueId: '126144',
}

export class BrooklynSteelScraper extends AegScraper {
  constructor() {
    super(brooklynSteelConfig)
  }
}
