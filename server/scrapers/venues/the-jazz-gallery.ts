import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * The Jazz Gallery, New York, NY. A Squarespace events page; see platforms/squarespace-list.ts.
 */

export const theJazzGalleryConfig: SquarespaceListConfig = {
  id: 'the-jazz-gallery',
  name: 'The Jazz Gallery',
  venueSlug: 'the-jazz-gallery',
  url: 'https://jazzgallery.org/calendar',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class TheJazzGalleryScraper extends SquarespaceListScraper {
  constructor() {
    super(theJazzGalleryConfig)
  }
}
