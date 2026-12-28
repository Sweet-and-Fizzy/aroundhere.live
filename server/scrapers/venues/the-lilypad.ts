import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * The Lilypad, Cambridge, MA. A Squarespace events page; see platforms/squarespace-list.ts.
 */

export const theLilypadConfig: SquarespaceListConfig = {
  id: 'the-lilypad',
  name: 'The Lilypad',
  venueSlug: 'the-lilypad',
  url: 'https://www.lilypadinman.com/home',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  categoriesAreGenres: true,
}

export class TheLilypadScraper extends SquarespaceListScraper {
  constructor() {
    super(theLilypadConfig)
  }
}
