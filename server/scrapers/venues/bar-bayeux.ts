import { SquarespaceListScraper, type SquarespaceListConfig } from '../platforms/squarespace-list'

/**
 * Bar Bayeux, Brooklyn, NY. A Squarespace events page; see platforms/squarespace-list.ts. Posts about
 * ten days ahead.
 */

const DAY = '(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)'
const CLOCK = '\\d{1,2}(?::\\d{2})?'
const SETS = `${CLOCK}(?:\\s*[-–&]\\s*${CLOCK})+\\s*(?:[ap]m)?`

/** "WED 8 & 9:30 Jerome Sabbagh Quartet": the day and set times are given beside the title. */
export function barBayeuxTitle(title: string): string {
  return title
    .replace(new RegExp(`^${DAY}\\b\\s*(?:[-–]\\s*|(?=${SETS}))`, 'i'), '')
    .replace(new RegExp(`(^|\\s)${SETS}(?=\\s|$)\\s*(?:[-–]\\s+)?`, 'i'), '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

export const barBayeuxConfig: SquarespaceListConfig = {
  id: 'bar-bayeux',
  name: 'Bar Bayeux',
  venueSlug: 'bar-bayeux',
  url: 'https://www.barbayeux.com/jazz',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The page does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
  cleanTitle: barBayeuxTitle,
}

export class BarBayeuxScraper extends SquarespaceListScraper {
  constructor() {
    super(barBayeuxConfig)
  }
}
