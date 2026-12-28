import { TicketWebListScraper, type TicketWebListConfig } from '../platforms/ticketweb-list'

/**
 * Sonia, Cambridge, MA. Listed on the Middle East's site, in its own building
 * around the corner (see platforms/ticketweb-list.ts).
 */

export const soniaConfig: TicketWebListConfig = {
  id: 'sonia',
  name: 'Sonia',
  venueSlug: 'sonia',
  url: 'https://mideastclub.com/sonia/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No default age: it changes by show, and each listing gives it
  rooms: [{ url: 'https://mideastclub.com/sonia/' }],
}

export class SoniaScraper extends TicketWebListScraper {
  constructor() {
    super(soniaConfig)
  }
}
