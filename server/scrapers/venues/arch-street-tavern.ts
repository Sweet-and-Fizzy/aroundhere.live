import type { ScraperConfig } from '../types'
import { SquarespaceListScraper } from '../platforms/squarespace-list'

/** Arch Street Tavern, Hartford, CT. */
export const archStreetTavernConfig: ScraperConfig = {
  id: 'arch-street-tavern',
  name: 'Arch Street Tavern',
  venueSlug: 'arch-street-tavern',
  url: 'https://www.archstreettavern.com/upcomingshows',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // About half its listings say 21+ and the rest say nothing; none says all ages
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export class ArchStreetTavernScraper extends SquarespaceListScraper {
  constructor() {
    super(archStreetTavernConfig)
  }
}
