import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * Satellite, Cambridge, MA. A Squarespace events page; see platforms/squarespace-list.ts. On Remnant
 * Brewing's site.
 */

export const satelliteConfig: SquarespaceListConfig = {
  id: 'satellite',
  name: 'Satellite',
  venueSlug: 'satellite',
  url: 'https://www.remnantsomerville.com/live',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class SatelliteScraper extends SquarespaceListScraper {
  constructor() {
    super(satelliteConfig)
  }
}
