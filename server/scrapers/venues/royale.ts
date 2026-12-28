import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * Royale, Boston, MA. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 *
 * Only in the combined Bowery Presents feed. Nightclub nights on royaleboston.com are not in it.
 */

export const royaleConfig: AegScraperConfig = {
  id: 'royale',
  name: 'Royale',
  venueSlug: 'royale',
  url: 'https://www.bowerypresents.com/boston/shows/royale',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/resources/8/events/7301mbln09/events.json',
  aegVenueId: '125679',
}

export class RoyaleScraper extends AegScraper {
  constructor() {
    super(royaleConfig)
  }
}
