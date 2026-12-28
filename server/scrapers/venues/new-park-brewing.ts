import type { ScraperConfig } from '../types'
import { WixEventsScraper } from '../platforms/wix-events'

/** New Park Brewing, West Hartford, CT. See platforms/wix-events.ts. */
export const newParkBrewingConfig: ScraperConfig = {
  id: 'new-park-brewing',
  name: 'New Park Brewing',
  venueSlug: 'new-park-brewing',
  url: 'https://www.newparkbrewing.com/purchase-tickets',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class NewParkBrewingScraper extends WixEventsScraper {
  constructor() {
    super(newParkBrewingConfig)
  }
}
