import { BerkleeScraper, type BerkleeScraperConfig } from '../platforms/berklee'

/**
 * Berklee Performance Center, Boston, MA. The college's large hall (see
 * platforms/berklee.ts).
 */

export const berkleePerformanceCenterConfig: BerkleeScraperConfig = {
  id: 'berklee-performance-center',
  name: 'Berklee Performance Center',
  venueSlug: 'berklee-performance-center',
  url: 'https://www.berklee.edu/events/performance-venues/berklee-performance-center',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  roomId: '1036156',
  roomName: 'Berklee Performance Center',
}

export class BerkleePerformanceCenterScraper extends BerkleeScraper {
  constructor() {
    super(berkleePerformanceCenterConfig)
  }
}
