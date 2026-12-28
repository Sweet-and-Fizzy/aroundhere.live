import { performance } from 'node:perf_hooks'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fetchTribePages, parseTribeEvents, tribeEventsUrl, type TribeParseOptions } from '../platforms/tribe'
import { greenDragonTavernConfig } from '../venues/green-dragon-tavern'
import { mrDooleysConfig } from '../venues/mr-dooleys'
import { pangeaTitle } from '../venues/pangea'
import { isClosureNotice } from '../utils/closure-notice'

// Trimmed from each site's /wp-json/tribe/events/v1/events, captured 2026-12-25
const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const load = (name: string) => JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'))
const pangea = load('tribe-pangea.json')
const zincBar = load('tribe-zincbar.json')
const longy = load('tribe-longy.json')
const musicKitchen = load('tribe-brooklyn-music-kitchen.json')
const rockwell = load('tribe-rockwell.json')

const options = (siteUrl: string, idPrefix = 'test-venue'): TribeParseOptions => ({
  siteUrl,
  timezone: 'America/New_York',
  idPrefix,
  now: new Date('2026-12-24T12:00:00Z'),
  until: new Date('2027-06-22T12:00:00Z'),
})

const byTitle = (events: ReturnType<typeof parseTribeEvents>, start: string) =>
  events.find(e => e.title.startsWith(start))!

describe('parseTribeEvents', () => {
  it('reads the wall-clock start in the venue time zone, not the site setting', () => {
    // Pangea's WordPress is set to UTC, but its times are New York times
    const events = parseTribeEvents(pangea, options('https://www.pangeanyc.com'))
    const farewell = byTitle(events, 'Cabaret Room: Farewell Party')
    expect(farewell.startsAt.toISOString()).toBe('2026-12-28T00:00:00.000Z')
    expect(farewell.endsAt?.toISOString()).toBe('2026-12-28T01:30:00.000Z')
    expect(farewell.startTimeUnknown).toBeUndefined()
  })

  it('decodes titles and maps ids and links', () => {
    const events = parseTribeEvents(pangea, options('https://www.pangeanyc.com', 'pangea'))
    const nye = byTitle(events, 'Jackson Scott')
    expect(nye.title).toBe('Jackson Scott – New Year’s Eve in the Front Lounge, 10:00pm')
    expect(nye.sourceEventId).toBe('pangea-tribe-16419')
    expect(nye.sourceUrl).toBe('https://www.pangeanyc.com/show/jackson-scott-new-years-eve-in-the-front-lounge-1000pm-3/')
    // Pangea starts at 10pm on New Year's Eve; in UTC it is already the next year
    expect(nye.startsAt.toISOString()).toBe('2027-01-01T03:00:00.000Z')
  })

  it('reads the price and the ticket link from the website field', () => {
    const farewell = byTitle(parseTribeEvents(pangea, options('https://www.pangeanyc.com')), 'Cabaret Room: Farewell')
    expect(farewell.coverCharge).toBe('$30')
    expect(farewell.ticketUrl).toBe('https://cur8.com/18134/project/143027')
    // The poster is in the description
    expect(farewell.imageUrl).toMatch(/^https:\/\/www\.pangeanyc\.com\/wp-content\/uploads\//)
  })

  it('keeps a price range as written', () => {
    const events = parseTribeEvents(rockwell, options('https://therockwell.org'))
    expect(byTitle(events, 'The Sloppy Boys').coverCharge).toBe('$20 – $25')
    expect(byTitle(events, 'Sh!t-Faced Shakespeare').coverCharge).toBe('$32.50 – $37.88')
  })

  it('leaves the end out when it equals the start', () => {
    const sloppy = byTitle(parseTribeEvents(rockwell, options('https://therockwell.org')), 'The Sloppy Boys')
    expect(sloppy.startsAt.toISOString()).toBe('2026-12-30T00:00:00.000Z')
    expect(sloppy.endsAt).toBeUndefined()
  })

  it('uses the large picture and the categories', () => {
    const sloppy = byTitle(parseTribeEvents(rockwell, options('https://therockwell.org')), 'The Sloppy Boys')
    expect(sloppy.imageUrl).toBe('https://therockwell.org/wp-content/uploads/2026/07/the-sloppy-boys-1229-1024x1024.png')
    expect(sloppy.genres).toEqual(expect.arrayContaining(['Music']))
    // No ticket seller is linked, so none is made up
    expect(sloppy.ticketUrl).toBeUndefined()
  })

  it('takes a ticket link from the description when the website field is not one', () => {
    const events = parseTribeEvents(musicKitchen, options('https://brooklynmusickitchen.com'))
    const show = byTitle(events, 'Breaking Sound Presents')
    expect(show.ticketUrl).toMatch(/^https:\/\/(link\.)?dice\.fm\//)
    // "brooklynmusickitchen.com" in the website field is the venue, so the link in the text wins
    expect(byTitle(events, 'Shanay Morant').ticketUrl).toMatch(/^https:\/\/posh\.vip\//)
  })

  it('strips page-builder shortcodes from the description', () => {
    const recital = byTitle(parseTribeEvents(longy, options('https://longy.edu')), 'MAIN STAGE: Pedja')
    expect(recital.description).toBeDefined()
    expect(recital.description).not.toMatch(/\[\/?vc_/)
    expect(recital.description).not.toContain('&#8221;')
    expect(recital.description!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length).toBeGreaterThan(80)
    expect(recital.startsAt.toISOString()).toBe('2027-01-16T00:00:00.000Z')
  })

  it('passes shows the venue marks cancelled in the title on as notices', () => {
    const events = parseTribeEvents(longy, options('https://longy.edu'))
    expect(events.filter(e => !isClosureNotice(e.title)).map(e => e.title)).toEqual([
      'MAIN STAGE: Pedja Mužijević, piano | From Shadow to Spotlight',
    ])
    const notices = events.filter(e => isClosureNotice(e.title))
    expect(notices.length).toBeGreaterThan(0)
    for (const notice of notices) expect(notice.sourceEventId).toMatch(/^test-venue-tribe-\d+$/)
  })

  it('reads the show time from the description of an all-day listing', () => {
    // Zinc Bar posts every show as all-day and gives the sets in the text
    const elew = byTitle(parseTribeEvents(zincBar, options('https://www.zincbar.com')), 'Elew Trio')
    expect(elew.startsAt.toISOString()).toBe('2026-12-29T00:00:00.000Z')
    expect(elew.startTimeUnknown).toBeUndefined()
    const valtinho = byTitle(parseTribeEvents(zincBar, options('https://www.zincbar.com')), 'Valtinho')
    expect(valtinho.startsAt.toISOString()).toBe('2026-12-28T00:30:00.000Z')
  })

  it('does not invent a time for an all-day listing that gives none', () => {
    const closed = byTitle(parseTribeEvents(zincBar, options('https://www.zincbar.com')), 'Club Closed')
    expect(closed.startTimeUnknown).toBe(true)
    expect(closed.dateIsLocal).toBe(true)
    expect(closed.endsAt).toBeUndefined()
    // The stand-in start is on the right local day
    expect(closed.startsAt.toISOString()).toBe('2026-12-26T01:00:00.000Z')
  })

  it('says the site gave the year, so the save step does not move a date a year back', () => {
    const events = parseTribeEvents(pangea, options('https://www.pangeanyc.com'))
    expect(events.length).toBeGreaterThan(0)
    for (const event of events) expect(event.yearGiven).toBe(true)
  })

  it('leaves out events after the window it asked for, in case a site ignores it', () => {
    const all = parseTribeEvents(rockwell, options('https://therockwell.org'))
    const last = all[all.length - 1]!.startsAt
    const shorter = parseTribeEvents(rockwell, { ...options('https://therockwell.org'), until: new Date(last.getTime() - 1) })
    expect(shorter).toHaveLength(all.length - 1)
  })

  it('leaves out listings the venue posts that are not events', () => {
    const events = parseTribeEvents(zincBar, { ...options('https://www.zincbar.com'), skipTitle: /^elew/i })
    expect(events.some(e => e.title === 'Elew Trio')).toBe(false)
    expect(events.some(e => e.title === 'Valtinho Anastácio')).toBe(true)
  })

  it('skips events that have already started', () => {
    const events = parseTribeEvents(rockwell, { ...options('https://therockwell.org'), now: new Date('2026-12-31T12:00:00Z') })
    expect(events.map(e => e.title)).toEqual(['Sh!t-Faced Shakespeare: Romeo & Juliet'])
  })

  it('throws when the body is not the expected shape', () => {
    expect(() => parseTribeEvents({ code: 'rest_no_route' }, options('https://x.test'))).toThrow('no events array')
    expect(() => parseTribeEvents(null, options('https://x.test'))).toThrow()
  })
})

describe('fetchTribePages', () => {
  const page = (n: number, next?: string) => ({ events: [{ id: n }], total_pages: 3, next_rest_url: next })

  it('follows next_rest_url until the last page', async () => {
    const urls: string[] = []
    const pages = await fetchTribePages('https://venue.test/wp-json/tribe/events/v1/events?page=1', async url => {
      urls.push(url)
      if (url.endsWith('page=1')) return page(1, 'https://venue.test/wp-json/tribe/events/v1/events?page=2')
      if (url.endsWith('page=2')) return page(2, 'https://venue.test/wp-json/tribe/events/v1/events?page=3')
      return page(3)
    }, 10)
    expect(pages).toHaveLength(3)
    expect(urls).toHaveLength(3)
  })

  // Saving part of a calendar would cancel the saved shows in the part left out
  it('fails rather than return part of a calendar longer than the page limit', async () => {
    let calls = 0
    await expect(fetchTribePages('https://venue.test/a', async () => {
      calls++
      return page(calls, `https://venue.test/a?page=${calls + 1}`)
    }, 2)).rejects.toThrow('more than 2 pages')
    expect(calls).toBe(2)
  })

  it('reads a calendar that ends exactly at the page limit', async () => {
    let calls = 0
    const pages = await fetchTribePages('https://venue.test/a', async () => {
      calls++
      return page(calls, calls < 2 ? `https://venue.test/a?page=${calls + 1}` : undefined)
    }, 2)
    expect(pages).toHaveLength(2)
  })

  it('fails rather than follow a next link to another site, or stop there', async () => {
    let calls = 0
    await expect(fetchTribePages('https://venue.test/a', async () => {
      calls++
      return page(1, 'https://elsewhere.test/a?page=2')
    }, 10)).rejects.toThrow('another site')
    expect(calls).toBe(1)
  })

  it('follows a next link that only adds or drops www', async () => {
    const pages = await fetchTribePages('https://venue.test/a', async url =>
      page(1, url.includes('www') ? undefined : 'https://www.venue.test/a?page=2'), 10)
    expect(pages).toHaveLength(2)
  })

  it('gives up on a site that takes minutes, so it cannot hold up the nightly run', async () => {
    let time = 0
    await expect(fetchTribePages('https://venue.test/a', async () => {
      time += 60_000
      return page(1, 'https://venue.test/a?page=2')
    }, 20, () => time)).rejects.toThrow('too slow')
    expect(time).toBeLessThanOrEqual(240_000)
  })
})

describe('how far ahead a calendar is read', () => {
  const now = new Date('2026-12-28T12:00:00Z')
  const endDate = (days?: number) => new URL(tribeEventsUrl('https://venue.test', 'America/New_York', now, days)).searchParams.get('end_date')

  it('is about six months unless the venue says otherwise', () => {
    expect(endDate()).toBe('2027-06-26')
    expect(endDate(14)).toBe('2027-01-11')
  })

  // The same few acts every week through June would crowd out everything else
  it('is two weeks for the pubs that list only names and repeat them weekly', () => {
    expect(mrDooleysConfig.windowDays).toBe(14)
    expect(greenDragonTavernConfig.windowDays).toBe(14)
  })
})

describe('a picture kept in the description', () => {
  const event = (description: string, image: unknown = false) => parseTribeEvents(
    { events: [{ id: 1, title: 'A show', start_date: '2026-12-30 19:00:00', description, image }] }, options('https://www.venue.test'))[0]!

  it('is used when the listing has none of its own, over https', () => {
    expect(event('<p>Hi</p><img src="http://www.venue.test/a&amp;b.jpg" width="432">').imageUrl).toBe('https://www.venue.test/a&b.jpg')
  })

  it('gives way to the listing picture', () => {
    expect(event('<img src="https://venue.test/a.jpg">', { url: 'https://venue.test/own.jpg' }).imageUrl).toBe('https://venue.test/own.jpg')
  })

  it('is not an icon, or something loaded from another site', () => {
    expect(event('<img src="https://venue.test/icon.png" width="32"><img src="https://tracker.test/p.gif"><img src="/relative.jpg">').imageUrl).toBeUndefined()
  })
})

describe('Pangea titles', () => {
  it.each([
    ['Cabaret Room: Tim Connell “An unCERTAIN Age”, 7:00pm', 'Tim Connell “An unCERTAIN Age”'],
    ['cabaret Room: Claire Martin OBE “Setting Standards”, 7:00pm', 'Claire Martin OBE “Setting Standards”'],
    ['Front Lounge: BUCK & A QUARTER, 7:00pm-10:30pm', 'BUCK & A QUARTER'],
    ['Cabaret Room: Pangea Jazz Night Series: GABRIELE TRANCHINA, 7:00pm, cash cover', 'Pangea Jazz Night Series: GABRIELE TRANCHINA'],
    ['Jackson Scott – New Year’s Eve in the Front Lounge, 10:00pm', 'Jackson Scott – New Year’s Eve in the Front Lounge'],
    ['CANCELLED: Cabaret Room: Someone, 7:00pm', 'CANCELLED: Cabaret Room: Someone'],
    ['The 7:00pm Show', 'The 7:00pm Show'],
    ['Cabaret Room: 7:00pm', '7:00pm'],
  ])('%s', (from, to) => expect(pangeaTitle(from)).toBe(to))

  it('are applied to what is saved', () => {
    const events = parseTribeEvents(pangea, { ...options('https://www.pangeanyc.com'), cleanTitle: pangeaTitle })
    expect(events.some(e => /^cabaret room:|\dpm$/i.test(e.title))).toBe(false)
    expect(byTitle(events, 'Farewell Party')).toBeDefined()
  })
})

describe('a broken or hostile description', () => {
  it.each(['[a ', '<', '<img '])('of endless "%s" is read quickly', (piece) => {
    const started = performance.now()
    parseTribeEvents({ events: [{ id: 1, title: 'A show', start_date: '2026-12-30 19:00:00', description: piece.repeat(60_000), image: false }] }, options('https://venue.test'))
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('does not bring a link that is not a web address', () => {
    const [event] = parseTribeEvents({ events: [{ id: 1, title: 'A show', start_date: '2026-12-30 19:00:00', url: 'javascript:alert(1)' }] }, options('https://venue.test'))
    expect(event!.sourceUrl).toBe('https://venue.test')
  })
})
