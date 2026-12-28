import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { parseUrl } from '../utils/links'
import { asHtml, atVenue, clean, clockTime, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/** Yale School of Music, New Haven, CT. The concerts page gives the next dozen, in several halls on campus. */
export const yaleSchoolOfMusicConfig: ScraperConfig = {
  id: 'yale-school-of-music',
  name: 'Yale School of Music',
  venueSlug: 'yale-school-of-music',
  url: 'https://music.yale.edu/concerts',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const AWAY = /\b(?:new york|carnegie|norfolk|boston|washington)\b/i

export function parseYaleConcerts(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('article.node--type-event').toArray()) {
    const card = $(element)
    const path = card.attr('about')
    const sourceUrl = linkOnPage(path, 'https://music.yale.edu/')
    const title = clean(card.find('h2').first().text())
    const when = clean(card.find('.event-date').first().text())
    const day = when.match(/^([A-Z][a-z]{2,8})\.? (\d{1,2})\b(?:, (20\d{2})\b)?/)
    const date = day ? listedDate(day[1]!, Number(day[2]), { year: day[3] ? Number(day[3]) : undefined }, options.now) : undefined
    const clock = clockTime(when)
    if (!path || !sourceUrl || !title || !date || !clock) {
      if (sourceUrl) options.unread.push(sourceUrl)
      continue
    }
    readable++
    const hall = clean(card.find('.field--name-field-location').first().text())
    const startsAt = atVenue(date, clock, options.timezone)
    if (AWAY.test(hall) || !inWindow(startsAt, options)) continue
    const series = clean(card.find('.field--name-field-production').first().text()).replace(/^recital - .*/i, 'Student recital')
    const about = [series, hall && `in ${hall}`].filter(Boolean).join(', ')
    events.push({
      title,
      description: about ? asHtml(`${about[0]!.toUpperCase()}${about.slice(1)}.`) : undefined,
      startsAt,
      yearGiven: day![3] ? true : undefined,
      dateIsLocal: true,
      ticketUrl: parseUrl(card.find('a.learn-more[href*="ticket"]').first().attr('href'))?.href,
      sourceUrl,
      sourceEventId: `${options.idPrefix}-${path.replace(/^\/events\//, '')}`,
      imageUrl: parseUrl(card.find('.bg-img').attr('style')?.match(/url\(["']?(.+?)["']?\)\s*;?\s*$/)?.[1])?.href,
    })
  }
  mustHaveRead(readable, 'concerts')
  return events
}

export class YaleSchoolOfMusicScraper extends ListScraper {
  protected override showsOnlyTheNext = true

  constructor() {
    super(yaleSchoolOfMusicConfig, parseYaleConcerts)
  }
}
