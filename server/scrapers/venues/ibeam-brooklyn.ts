import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * IBeam Brooklyn, Brooklyn, NY. A Squarespace events page; see platforms/squarespace-list.ts.
 */

export const ibeamBrooklynConfig: SquarespaceListConfig = {
  id: 'ibeam-brooklyn',
  name: 'IBeam Brooklyn',
  venueSlug: 'ibeam-brooklyn',
  url: 'https://www.ibeambrooklyn.com/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class IbeamBrooklynScraper extends SquarespaceListScraper {
  constructor() {
    super(ibeamBrooklynConfig)
  }
}
