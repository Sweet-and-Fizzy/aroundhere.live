import { TicketWebListScraper, type TicketWebListConfig } from '../platforms/ticketweb-list'

/**
 * The Middle East, Cambridge, MA. Four rooms at one address, each with its own
 * list (see platforms/ticketweb-list.ts). Sonia, on the same site, is a venue of its own.
 */

export const middleEastConfig: TicketWebListConfig = {
  id: 'middle-east',
  name: 'Middle East',
  venueSlug: 'middle-east',
  url: 'https://mideastclub.com/calendar/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No default age: it changes by show, and each listing gives it
  rooms: [
    { url: 'https://mideastclub.com/upstairs/', room: 'Upstairs at the Middle East' },
    { url: 'https://mideastclub.com/downstairs/', room: 'Downstairs at the Middle East' },
    { url: 'https://mideastclub.com/zuzu/', room: 'In Zuzu at the Middle East' },
    { url: 'https://mideastclub.com/corner/', room: 'In the Corner at the Middle East' },
  ],
}

export class MiddleEastScraper extends TicketWebListScraper {
  constructor() {
    super(middleEastConfig)
  }
}
