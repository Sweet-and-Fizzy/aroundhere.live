import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * Pangea, New York, NY. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 *
 * Two rooms, named at the start of each title, with the time at the end. The
 * site's WordPress is set to UTC, which the adapter allows for. Pictures are in
 * the descriptions.
 */

const ROOM = /^(?:cabaret room|front lounge):\s*/i
const TIME = /,\s*\d{1,2}(?::\d{2})?\s*[ap]m(?:\s*[-–]\s*\d{1,2}(?::\d{2})?\s*[ap]m)?(?:,\s*cash cover)?\s*$/i

/** "Cabaret Room: Tim Connell, 7:00pm" is a show called "Tim Connell". */
export function pangeaTitle(title: string): string {
  return title.replace(ROOM, '').replace(TIME, '')
}

export const pangeaConfig: TribeScraperConfig = {
  id: 'pangea',
  name: 'Pangea',
  venueSlug: 'pangea',
  url: 'https://www.pangeanyc.com/music/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The site does not say; a supper club
  defaultAgeRestriction: 'ALL_AGES',
  siteUrl: 'https://www.pangeanyc.com',
  cleanTitle: pangeaTitle,
}

export class PangeaScraper extends TribeEventsScraper {
  constructor() {
    super(pangeaConfig)
  }
}
