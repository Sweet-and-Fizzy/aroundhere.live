import { ViewcyScraper, type ViewcyScraperConfig } from '../platforms/viewcy'

/**
 * Barbès, Brooklyn, NY. Calendar on Viewcy; see platforms/viewcy.ts.
 */

export const barbesConfig: ViewcyScraperConfig = {
  id: 'barbes',
  name: 'Barbès',
  venueSlug: 'barbes',
  url: 'https://www.barbesbrooklyn.com/events',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
  organization: 'barbes',
}

export class BarbesScraper extends ViewcyScraper {
  constructor() {
    super(barbesConfig)
  }
}
