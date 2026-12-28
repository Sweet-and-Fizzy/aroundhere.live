import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * Lou's, Cambridge, MA. A Squarespace events page; see platforms/squarespace-list.ts.
 */

/** "DJ Johnny Stevens — in the lounge": the room is not part of the title. */
export function lousTitle(title: string): string {
  return title.replace(/\s*[-–—]\s*in the (?:lounge|performance space)\s*$/i, '').trim()
}

export const lousConfig: SquarespaceListConfig = {
  id: 'lous',
  name: "Lou's",
  venueSlug: 'lous',
  url: 'https://www.wearelous.com/lous-live',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  cleanTitle: lousTitle,
}

export class LousScraper extends SquarespaceListScraper {
  constructor() {
    super(lousConfig)
  }
}
