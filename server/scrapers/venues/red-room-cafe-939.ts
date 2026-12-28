import { BerkleeScraper, type BerkleeScraperConfig } from '../platforms/berklee'

/**
 * Red Room at Cafe 939, Boston, MA. Berklee's 200-person club (see
 * platforms/berklee.ts).
 */

export const redRoomCafe939Config: BerkleeScraperConfig = {
  id: 'red-room-cafe-939',
  name: 'Red Room at Cafe 939',
  venueSlug: 'red-room-cafe-939',
  url: 'https://www.berklee.edu/events/performance-venues/red-room',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // "All shows are all ages", on its Plan Your Visit page
  defaultAgeRestriction: 'ALL_AGES',
  roomId: '1036838',
  roomName: 'Red Room at Cafe 939',
}

export class RedRoomCafe939Scraper extends BerkleeScraper {
  constructor() {
    super(redRoomCafe939Config)
  }
}
