import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * The Sinclair, Cambridge, MA. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 *
 * Only in the combined Bowery Presents feed.
 */

export const theSinclairConfig: AegScraperConfig = {
  id: 'the-sinclair',
  name: 'The Sinclair',
  venueSlug: 'the-sinclair',
  url: 'https://www.sinclaircambridge.com/events',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/resources/8/events/7301mbln09/events.json',
  aegVenueId: '124878',
}

export class TheSinclairScraper extends AegScraper {
  constructor() {
    super(theSinclairConfig)
  }
}
