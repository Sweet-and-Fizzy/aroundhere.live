import { PlaywrightScraper, navigationError } from '../base'
import { WixCalendarScraper } from '../platforms/wix-calendar'
import type { ScrapedEvent } from '../types'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'

// Days the venue is shut, which it posts on the same calendar
export const CLOSED = /^\s*closed\b/i

/**
 * The start from a calendar date (YYYY-MM-DD) and its details line, such as
 * "Saturday, 13 December  11:00 pm". Many listings give no time.
 */
export function parseFameStart(
  date: string,
  details: string | undefined,
  timezone: string
): { startsAt: Date; startTimeUnknown: boolean } {
  const match = details?.match(/(\d{1,2}):(\d{2})\s*(am|pm)/i)
  if (!match) return { startsAt: fromZonedTime(`${date}T20:00:00`, timezone), startTimeUnknown: true }

  const hour = (Number(match[1]) % 12) + (match[3]!.toLowerCase() === 'pm' ? 12 : 0)
  return {
    startsAt: fromZonedTime(`${date}T${String(hour).padStart(2, '0')}:${match[2]}:00`, timezone),
    startTimeUnknown: false,
  }
}

export class FameScraper extends PlaywrightScraper {
  constructor() {
    super({
      id: 'fame',
      name: 'Fame (Holyoke)',
      venueSlug: 'fame',
      url: 'https://www.fameholyoke.com/about-5',
      enabled: true,
      category: 'VENUE',
      priority: 10,
      timezone: 'America/New_York',
    })
  }

  // Override to use custom navigation strategy for Wix
  override async scrape() {
    const startTime = Date.now()
    const errors: string[] = []
    let events: ScrapedEvent[] = []

    try {
      await this.initialize()

      if (!this.page) {
        throw new Error('Page not initialized')
      }

      // Navigate with more lenient settings for Wix sites
      console.log('Navigating to Fame calendar page...')
      const response = await this.page.goto(this.config.url, {
        waitUntil: 'domcontentloaded', // Don't wait for networkidle (Wix has lots of background requests)
        timeout: 45000,
      })

      // Wait for the page to be stable
      await this.page.waitForLoadState('load')
      console.log('Page loaded, waiting for calendar iframe...')
      await this.page.waitForTimeout(4000) // Give iframe time to load

      // Use the WixCalendarScraper helper
      const calendarEvents = await WixCalendarScraper.scrapeCalendar(this.page, {
        monthsToScrape: 3, // Get 3 months of events
        extractDetails: true, // Extract details from modal iframes
        timeout: 20000,
      })

      console.log(`Found ${calendarEvents.length} events on Fame calendar`)

      // Convert calendar events to ScrapedEvent format
      events = calendarEvents.filter(event => !CLOSED.test(event.title)).map(event => {
        const { startsAt, startTimeUnknown } = parseFameStart(event.date, event.details?.time, this.config.timezone)
        const titleSlug = event.title.toLowerCase().replace(/\s+/g, '-')

        const scrapedEvent: ScrapedEvent = {
          title: event.title,
          startsAt,
          startTimeUnknown,
          sourceUrl: this.config.url,
          // Two showings of one event on a day differ only by time
          sourceEventId: startTimeUnknown
            ? `${event.date}-${titleSlug}`
            : `${event.date}-${formatInTimeZone(startsAt, this.config.timezone, 'HHmm')}-${titleSlug}`,
        }

        // Add optional fields if available
        if (event.details?.description) {
          scrapedEvent.description = event.details.description
        }

        if (event.details?.price) {
          scrapedEvent.coverCharge = event.details.price
        }

        if (event.details?.url) {
          scrapedEvent.ticketUrl = event.details.url
        }

        if (event.details?.image) {
          scrapedEvent.imageUrl = event.details.image
        }

        // Set end date for multi-day events
        if (event.isMultiDay) {
          // End at midnight the next day
          const endDate = new Date(startsAt)
          endDate.setDate(endDate.getDate() + 1)
          endDate.setHours(23, 59, 59, 999)
          scrapedEvent.endsAt = endDate
        }

        return scrapedEvent
      })

      const navError = navigationError(response?.status(), response?.url(), events.length)
      if (navError) throw new Error(navError)

      console.log(`[${this.config.name}] Scraped ${events.length} events total`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    } finally {
      await this.cleanup()
    }

    return {
      success: errors.length === 0,
      events,
      errors,
      scrapedAt: new Date(),
      duration: Date.now() - startTime,
    }
  }

  // Required by base class but not used since we override scrape()
  protected async parseEvents(_html: string): Promise<ScrapedEvent[]> {
    return []
  }

  override async waitForContent(): Promise<void> {
    // Not used - we handle navigation in parseEvents
  }
}
