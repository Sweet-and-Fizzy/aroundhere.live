import { TockifyScraper, type TockifyScraperConfig } from '../platforms/tockify'

/**
 * Square Root, Boston (Roslindale), MA. A coffee and beer bar whose site shows a
 * Tockify calendar (see platforms/tockify.ts). It gives titles and times only.
 */

export const squareRootConfig: TockifyScraperConfig = {
  id: 'square-root',
  name: 'Square Root',
  venueSlug: 'square-root',
  url: 'https://squarerootrozzie.com/events/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The venue's real calendar, for all its name
  calendar: 'sqrozzietester',
  // Dates kept free for a booking: "Hold for Movie"
  skipTitle: /^\W*(?:hold for|closed)\b|\bprivate (?:party|event)\b/i,
}

export class SquareRootScraper extends TockifyScraper {
  constructor() {
    super(squareRootConfig)
  }
}
