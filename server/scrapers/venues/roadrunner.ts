import { AegScraper, type AegScraperConfig } from '../platforms/aeg'

/**
 * Roadrunner, Boston, MA. An AEG / Bowery Presents room; events come from AEG's
 * public events.json feed (see platforms/aeg.ts).
 */

export const roadrunnerConfig: AegScraperConfig = {
  id: 'roadrunner',
  name: 'Roadrunner',
  venueSlug: 'roadrunner',
  url: 'https://www.roadrunnerboston.com/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  feedUrl: 'https://aegwebprod.blob.core.windows.net/json/events/219/events.json',
  aegVenueId: '128223',
}

export class RoadrunnerScraper extends AegScraper {
  constructor() {
    super(roadrunnerConfig)
  }
}
