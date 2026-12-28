import { TockifyScraper, type TockifyScraperConfig } from '../platforms/tockify'

/**
 * Midway Cafe, Boston (Jamaica Plain), MA. The site shows a Tockify calendar
 * (see platforms/tockify.ts).
 */

export const midwayCafeConfig: TockifyScraperConfig = {
  id: 'midway-cafe',
  name: 'Midway Cafe',
  venueSlug: 'midway-cafe',
  url: 'https://www.midwaycafe.com',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // Nearly every listing gives its age: 21+ at night, all ages for the matinees.
  // The rest are nights at a bar, so 21+ until told otherwise.
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
  calendar: 'midwaycafejp',
  // "**Closed for Private Party**"
  skipTitle: /^\W*closed\b|\bprivate (?:party|event)\b/i,
}

export class MidwayCafeScraper extends TockifyScraper {
  constructor() {
    super(midwayCafeConfig)
  }
}
