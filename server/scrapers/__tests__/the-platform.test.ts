import { describe, expect, it } from 'vitest'
import { parsePlatformListing, parsePlatformShow, readPlatform } from '../venues/the-platform'

const options = { timezone: 'America/New_York', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }
const performance = (id: number, rendered: string) => ({ id, status: 'publish', title: { rendered } })
const show = (slug: string, rendered: string) => ({ slug, title: { rendered }, link: `https://www.theplatformkendall.org/productions/${slug}/` })

const showPage = `<main id="brx-content"><div class="bricks-video-preview-image" style="background-image: url(https://www.theplatformkendall.org/a.png);"></div>
  <div class="dt_fld">Fri, Mar 12 2027, 8PM</div><h3 class="mn_titl">RUBBERBAND</h3><a class="by_btn" href="https://my.theplatformkendall.org/1763/">BUY</a>
  <ul class="btm_lst"><li>Tickets start at $35</li><li>Members save $6</li></ul>
  <div class="performance-item"><a class="performance-buy" href="https://my.theplatformkendall.org/1763/1765">BUY TIX</a><a href="https://www.theplatformkendall.org/?download_performance_ics=5124">iCal</a></div>
  <div class="brxe-text"><p>A new creation for ten dancers, set to a live score.</p></div>
  <div class="productions-grid"><img src="https://www.theplatformkendall.org/other.png"></div><div class="brxe-text"><p>Members make it happen all year.</p></div></main>`

describe('The Platform\'s listing', () => {
  it('gives each performance of an announced show, under the show\'s own title', () => {
    const { events, unlisted } = parsePlatformListing(
      [performance(5124, 'RUBBERBAND &#8211; 2027-03-13 20:00'), performance(5121, 'RUBBERBAND &#8211; 2027-03-12 20:00'), performance(9, 'KALOS &#8211; 2027-01-16 20:00')],
      [show('rubberband-reckless-underdog', 'Rubberband')], options)
    expect(events.map(event => [event.sourceEventId, event.title, event.startsAt.toISOString()])).toEqual([
      ['the-platform-5121', 'Rubberband', '2027-03-13T01:00:00.000Z'], ['the-platform-5124', 'Rubberband', '2027-03-14T01:00:00.000Z'],
    ])
    expect(events[0]).toMatchObject({ yearGiven: true, dateIsLocal: true, sourceUrl: 'https://www.theplatformkendall.org/productions/rubberband-reckless-underdog/' })
    // No page of its own yet, so not announced
    expect(unlisted).toEqual(['KALOS'])
  })

  it('matches shows whose two titles differ a little', () => {
    const titles: Array<[string, string]> = [
      ['CASSIE KOLLMAN', 'CASSIE KOLLMAN FY27'], ['TAMARA JOKIC', 'Tamara Jokić'], ['BALLA KOUYATÉ + MATCHUME ZANGO', 'Balla Kouyaté &amp; Matchume Zango'],
      ['SOLE DEFINED', 'Sole Defined: &#8220;ZAZ&#8221;'], ['DEBASHISH BHATTACHARYA TRIO', 'Debashish Bhattacharya'], ['KURT ELLING WITH FRED HERSCH', 'Kurt Elling&#8217;s Wildflowers'],
    ]
    for (const [listed, title] of titles) {
      expect(parsePlatformListing([performance(1, `${listed} &#8211; 2027-02-05 20:00`)], [show('x', title), show('y', 'Alash')], options).events[0]?.sourceUrl).toContain('/x/')
    }
    expect(parsePlatformListing([performance(1, 'CASSIE KOLLMAN &#8211; 2027-02-05 20:00')], [show('x', 'CASSIE KOLLMAN FY27')], options).events[0]!.title).toBe('CASSIE KOLLMAN')
  })

  it('does not take one show for another that opens the same way', () => {
    const page = (listed: string, ...titles: string[]) => parsePlatformListing([performance(1, `${listed} &#8211; 2027-02-05 20:00`)], titles.map((title, i) => show(`p${i}`, title)), options)
    for (const [listed, title] of [
      ['AN EVENING WITH JUDY COLLINS', 'An Evening With Rhiannon Giddens'], ['THE GREAT GATSBY BALLET', 'The Great Leap Trio'], ['GLOBAL ARTS LIVE MDOU MOCTAR', 'Global Arts Live: Fatoumata Diawara'],
    ]) expect(page(listed!, title!)).toMatchObject({ events: [], unread: ['the-platform-1'] })
    expect(page('KURT ELLING WITH FRED HERSCH', 'Kurt Elling Sings', 'Kurt Elling&#8217;s Wildflowers').events).toEqual([])
  })

  it('leaves out what is over or has no date', () => {
    const { events } = parsePlatformListing([performance(1, 'ALASH &#8211; 2026-11-05 19:00'), performance(2, 'Opening Day'), performance(3, 'ALASH &#8211; 2027-01-24 19:30')], [show('alash', 'Alash')], options)
    expect(events.map(event => event.sourceEventId)).toEqual(['the-platform-3'])
  })

  it('refuses lists it does not know', () => {
    expect(() => parsePlatformListing({ code: 'rest_no_route' }, [], options)).toThrow(/not a list/)
    expect(() => parsePlatformListing([performance(1, 'ALASH')], [show('alash', 'Alash')], options)).toThrow(/could not be read/)
  })
})

describe('a show\'s page on The Platform', () => {
  it('gives the text, picture, price and each night\'s ticket link', () => {
    const details = parsePlatformShow(showPage)
    expect(details).toMatchObject({ imageUrl: 'https://www.theplatformkendall.org/a.png', coverCharge: 'From $35', ticketUrl: 'https://my.theplatformkendall.org/1763/' })
    expect(details.description).toContain('ten dancers')
    expect(details.description).not.toContain('Members')
    expect(details.ticketUrls.get('5124')).toBe('https://my.theplatformkendall.org/1763/1765')
  })
})

describe('reading The Platform', () => {
  const lists: Record<string, unknown> = {
    performance: [performance(5121, 'RUBBERBAND &#8211; 2027-03-12 20:00'), performance(5124, 'RUBBERBAND &#8211; 2027-03-13 20:00'), performance(3, 'ALASH &#8211; 2027-01-24 19:30')],
    production: [show('rubberband', 'RUBBERBAND'), show('alash', 'Alash')],
  }
  const json = async (url: string) => lists[/v2\/(\w+)/.exec(url)![1]!]

  it('opens each show\'s page once, and reports one that fails', async () => {
    const opened: string[] = []
    const result = await readPlatform(options, json, async (url) => {
      opened.push(url)
      if (url.includes('alash')) throw new Error('HTTP 500')
      return showPage
    })
    expect(opened).toHaveLength(2)
    expect(result.failedUrls).toEqual(['https://www.theplatformkendall.org/productions/alash/'])
    expect(result.events[0]!.detailsUnread).toBe(true)
    expect(result.events.map(event => event.ticketUrl)).toEqual([undefined, 'https://my.theplatformkendall.org/1763/', 'https://my.theplatformkendall.org/1763/1765'])
  })

  it('opens only the soonest shows\' pages', async () => {
    const opened: string[] = []
    const result = await readPlatform(options, json, async (url) => { opened.push(url); return showPage }, 1)
    expect(opened).toEqual(['https://www.theplatformkendall.org/productions/alash/'])
    expect(result.events).toHaveLength(3)
  })

  it('stops opening pages when time runs short', async () => {
    const opened: string[] = []
    let clock = 0
    const slow = async (url: string) => { opened.push(url); clock += 4 * 60_000; return showPage }
    const result = await readPlatform(options, json, slow, 15, () => clock)
    expect(opened).toHaveLength(1)
    expect(result.events).toHaveLength(3)
    // Its saved text stays
    expect(result.events.map(event => event.detailsUnread)).toEqual([undefined, true, true])
  })

  it('reads a list that ends exactly at the end of a page', async () => {
    const full = Array.from({ length: 100 }, (_, i) => show(`s${i}`, `Show ${i}`))
    const answer = async (url: string) => {
      if (!url.includes('production')) return lists.performance
      if (url.includes('&page=1&')) return [...lists.production as object[], ...full].slice(0, 100)
      throw new Error(`HTTP 400 Bad Request from ${url}`)
    }
    expect((await readPlatform(options, answer, async () => showPage)).events).toHaveLength(3)
  })

  it('takes the show whose title fits the performance best', async () => {
    const both = [show('nut', 'Squirrel Nut Zippers'), show('nut-holiday', 'Squirrel Nut Zippers Holiday')]
    const performance = [{ id: 9, title: { rendered: 'Squirrel Nut Zippers Holiday Caravan – 2027-01-20 20:00' } }]
    const result = await readPlatform(options, async url => url.includes('production') ? both : performance, async () => showPage)
    expect(result.events.map(event => event.title)).toEqual(['Squirrel Nut Zippers Holiday'])
  })

  it('fails when a list may go on past its first page', async () => {
    const full = Array.from({ length: 100 }, (_, i) => show(`s${i}`, `Show ${i}`))
    await expect(readPlatform(options, async url => url.includes('production') ? full : lists.performance, async () => showPage)).rejects.toThrow(/part of it/)
  })
})
