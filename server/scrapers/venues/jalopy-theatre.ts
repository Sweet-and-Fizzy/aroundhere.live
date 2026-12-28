import { ViewcyScraper, type ViewcyScraperConfig } from '../platforms/viewcy'

/**
 * Jalopy Theatre, Brooklyn, NY. A folk music theater and school. Calendar on
 * Viewcy; see platforms/viewcy.ts.
 */

export const jalopyTheatreConfig: ViewcyScraperConfig = {
  id: 'jalopy-theatre',
  name: 'Jalopy Theatre',
  venueSlug: 'jalopy-theatre',
  url: 'https://jalopytheatre.org/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  organization: 'jalopytheatre',
}

export class JalopyTheatreScraper extends ViewcyScraper {
  constructor() {
    super(jalopyTheatreConfig)
  }
}
