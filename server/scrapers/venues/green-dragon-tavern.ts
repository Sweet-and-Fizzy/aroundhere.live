import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * The Green Dragon Tavern, Boston, MA. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 *
 * Same site build as Mr. Dooley's: band names only, no pictures or descriptions.
 */

export const greenDragonTavernConfig: TribeScraperConfig = {
  id: 'green-dragon-tavern',
  name: 'The Green Dragon Tavern',
  venueSlug: 'green-dragon-tavern',
  url: 'https://www.greendragonboston.com/events/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  siteUrl: 'https://www.greendragonboston.com',
  // The same acts come round every week, so months of them would crowd the list
  windowDays: 14,
}

export class GreenDragonTavernScraper extends TribeEventsScraper {
  constructor() {
    super(greenDragonTavernConfig)
  }
}
