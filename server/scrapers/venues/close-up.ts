import { ViewcyScraper, type ViewcyScraperConfig } from '../platforms/viewcy'

/**
 * Close Up, New York, NY. Calendar on Viewcy; see platforms/viewcy.ts.
 */

export const closeUpConfig: ViewcyScraperConfig = {
  id: 'close-up',
  name: 'Close Up',
  venueSlug: 'close-up',
  url: 'https://www.closeupnyc.com/calendar',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  organization: 'closeup',
}

export class CloseUpScraper extends ViewcyScraper {
  constructor() {
    super(closeUpConfig)
  }
}
