import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * Wonderville, Brooklyn, NY. A Squarespace events page; see platforms/squarespace-list.ts. An arcade
 * bar: bands, game nights and screenings.
 */

export const wondervilleConfig: SquarespaceListConfig = {
  id: 'wonderville',
  name: 'Wonderville',
  venueSlug: 'wonderville',
  url: 'https://www.wonderville.nyc/events',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The page does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export class WondervilleScraper extends SquarespaceListScraper {
  constructor() {
    super(wondervilleConfig)
  }
}
