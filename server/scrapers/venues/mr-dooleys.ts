import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * Mr. Dooley's, Boston, MA. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 *
 * Irish pub. Listings are band names only, with no pictures or descriptions.
 */

export const mrDooleysConfig: TribeScraperConfig = {
  id: 'mr-dooleys',
  name: 'Mr. Dooley\'s',
  venueSlug: 'mr-dooleys',
  url: 'https://www.mrdooleys.com/events/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  siteUrl: 'https://www.mrdooleys.com',
  // The same acts come round every week, so months of them would crowd the list
  windowDays: 14,
}

export class MrDooleysScraper extends TribeEventsScraper {
  constructor() {
    super(mrDooleysConfig)
  }
}
