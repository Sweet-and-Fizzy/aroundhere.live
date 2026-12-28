import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * Zinc Bar, New York, NY. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 *
 * Every show is posted as all-day; the set times are read from the text.
 */

export const zincBarConfig: TribeScraperConfig = {
  id: 'zinc-bar',
  name: 'Zinc Bar',
  venueSlug: 'zinc-bar',
  url: 'https://www.zincbar.com/events/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
  siteUrl: 'https://www.zincbar.com',
  // The bar posts its cocktail hours as listings
  skipTitle: /^\s*open for cocktails\b/i,
}

export class ZincBarScraper extends TribeEventsScraper {
  constructor() {
    super(zincBarConfig)
  }
}
