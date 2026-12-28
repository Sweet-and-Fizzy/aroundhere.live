import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReadOptions } from '../platforms/list-scraper'
import { parsePremierList } from '../platforms/premier-concerts'
import { parseWixEvents } from '../platforms/wix-events'
import { politeFetchText } from '../utils/polite-fetch'
import { BestVideoScraper } from '../venues/best-video'
import { MilfordArtsCouncilScraper, parseMilfordArts } from '../venues/milford-arts-council'
import { parseToadsPlace } from '../venues/toads-place'
import { parseYaleConcerts } from '../venues/yale-school-of-music'
import { parseWebster } from '../venues/the-webster'
import { BlackEyedSallysScraper, parseBlackEyedSallys } from '../venues/black-eyed-sallys'
import { parseSeaTea, SeaTeaComedyTheaterScraper } from '../venues/sea-tea-comedy-theater'
import { parseHungryTiger } from '../venues/hungry-tiger'
import { parseElicit } from '../venues/elicit-manchester'

vi.mock('../utils/polite-fetch', () => ({ politeFetchText: vi.fn() }))

const options = (unread: string[] = []): ReadOptions => ({ pageUrl: 'https://venue.example/shows', idPrefix: 'v', timezone: 'America/New_York', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-10-01T00:00:00Z'), unread })
const at = (iso: string) => new Date(iso)

describe('Toad\'s Place', () => {
  const row = ({ day = '09', month = 'jan', weekday = 'sat', title = 'OPUS&#8217; BLIZZARD', body = '<p>= BLIZZARD TOUR =<br />Lords of Salem<br />Gang Green</p><p>Advance Tickets From: $14.00<br />Day of Show Tickets From: $17.00</p><p><span>Doors 4:20</span><span>pm | Show 4:45pm<br />All Ages</span></p>', id = '87381110' } = {}) => `
<div class="et_pb_with_border et_pb_row et_pb_row_7"><div class="et_pb_column"><h4 class="et_pb_module_header"><span>${day}</span></h4><div class="et_pb_blurb_description"><p>${month}</p> <p>${weekday}</p></div></div>
<div><img src="https://www.toadsplace.com/wp-content/uploads/2026/10/opusweb.jpg"/></div><div class="et_pb_text_inner"><h3><strong>${title}</strong></h3> ${body}</div>
<a class="et_pb_button" href="https://www.etix.com/ticket/p/${id}/opus">GET TICKETS</a></div>`

  it('reads a show, with the year worked out from the weekday', () => {
    const [show] = parseToadsPlace(row(), options())
    expect(show).toMatchObject({ title: 'OPUS\u2019 BLIZZARD', startsAt: at('2027-01-09T21:45:00Z'), doorsAt: at('2027-01-09T21:20:00Z'), ageRestriction: 'ALL_AGES', coverCharge: '$14 - $17', sourceEventId: 'v-etix-87381110', imageUrl: 'https://www.toadsplace.com/wp-content/uploads/2026/10/opusweb.jpg' })
    expect(show!.description).toBe('BLIZZARD TOUR<br>\nLords of Salem<br>\nGang Green')
  })

  it('starts a dance party when doors open, and drops who is presenting', () => {
    const [show] = parseToadsPlace(row({ title: 'Live Nation Presents: JOSH FAWAZ', body: '<p><span>Doors 9:30</span><span>pm<br />18+</span></p>' }), options())
    expect(show).toMatchObject({ title: 'JOSH FAWAZ', startsAt: at('2027-01-10T02:30:00Z'), doorsAt: undefined, ageRestriction: 'EIGHTEEN_PLUS', description: undefined })
  })

  it('reports a show whose date does not fit its weekday', () => {
    const unread: string[] = []
    expect(parseToadsPlace(row() + row({ weekday: 'mon', id: '5' }), options(unread))).toHaveLength(1)
    expect(unread).toEqual(['v-etix-5'])
  })

  it('fails when there are no shows', () => {
    expect(() => parseToadsPlace('<h2>UPCOMING SHOWS</h2>', options())).toThrow()
  })
})

describe('College Street Music Hall and District Music Hall', () => {
  const show = (time = 'Doors: 8:30 pm | Show: 9:30 pm') => `<article class="sg-1 sg__event status-live"><img src="https://img.evbuc.com/one?w=450&#038;h=200"><h2 class="sg__title"><a href="/info-page-sg/e/tmbg-1999112658777">They Might Be Giants &#8211; All The Best!</a></h2><div class="sg__summary"> with \u200eJonathan Coulton</div>
<time class="sg__head-date"><time class="eaw-time published" datetime="2026-12-31T21:30:00+00:00">Thu 12.31.26</time></time><div class="sg__door-time door-time">${time}</div><div class="sg__age-resriction age-restriction">Min. Age: 16+</div>
<a class="book-now__link" href="https://www.eventbrite.com/e/tmbg-tickets-1999112658777"><button>TICKETS</button></a></article>`

  it('reads the show time as local, though the page marks it as UTC', () => {
    expect(parsePremierList(show(), options())[0]).toMatchObject({ title: 'They Might Be Giants \u2013 All The Best!', startsAt: at('2027-01-01T02:30:00Z'), doorsAt: at('2027-01-01T01:30:00Z'), yearGiven: true, ageRestriction: 'SIXTEEN_PLUS', description: 'With Jonathan Coulton', ticketUrl: 'https://www.eventbrite.com/e/tmbg-tickets-1999112658777', sourceEventId: 'v-eventbrite-1999112658777', imageUrl: 'https://img.evbuc.com/one?w=450&h=200' })
  })

  it('says nothing for a line that only leads into the title', () => {
    expect(parsePremierList(show().replace('with \u200eJonathan Coulton', 'An Evening with'), options())[0]!.description).toBeUndefined()
  })

  it('uses the time in the date when no times are listed', () => {
    expect(parsePremierList(show(''), options())[0]!.startsAt).toEqual(at('2027-01-01T02:30:00Z'))
  })

  it('fails when there are no shows', () => {
    expect(() => parsePremierList('<main></main>', options())).toThrow()
  })
})

describe('Milford Arts Council', () => {
  const item = ({ slug = 'mac-bash', categories = ['concerts', 'folk'], when = '<span class="tribe-event-date-start">January 9, 2027 @ 2:00 pm</span> - <span class="tribe-event-time">6:00 pm</span>' } = {}) => `<article class="tribe-events-calendar-list__event post-1 ${categories.map(name => `cat_${name}`).join(' ')}"><img src="data:image/svg+xml,x" data-lazy-src="https://milfordarts.org/wp-content/uploads/a.png"/><a href="https://milfordarts.org/event/${slug}/" class="tribe-events-calendar-list__event-title-link"> MAC BASH &#8211; Roost </a><time class="tribe-events-calendar-list__event-datetime">${when}</time><div class="tribe-events-calendar-list__event-description"><p>The MAC BASH returns this season.</p></div></article>`
  const next = '<a class="tribe-events-c-nav__next" href="https://milfordarts.org/events/list/page/2/">Next</a>'
  afterEach(() => vi.useRealTimers())

  it('reads an event from the page people see', () => {
    expect(parseMilfordArts(item(), options())[0]).toMatchObject({ title: 'MAC BASH \u2013 Roost', startsAt: at('2027-01-09T19:00:00Z'), endsAt: at('2027-01-09T23:00:00Z'), yearGiven: true, genres: ['Concerts', 'Folk'], description: '<p>The MAC BASH returns this season.</p>', imageUrl: 'https://milfordarts.org/wp-content/uploads/a.png', sourceEventId: 'v-mac-bash' })
  })

  it('leaves out classes, groups for members and calls for artists, but not classical concerts', () => {
    const listed = (...categories: string[]) => parseMilfordArts(item({ slug: 'x', categories }) + item(), options()).length === 2
    for (const names of [['art-classes', 'participation'], ['affinity-group'], ['art', 'artist-call']]) expect(listed(...names)).toBe(false)
    for (const names of [['classical', 'concerts'], ['open-mic'], ['art', 'reception']]) expect(listed(...names)).toBe(true)
  })

  it('lists an exhibit that is also a call for artists', () => {
    expect(parseMilfordArts(item({ categories: ['art', 'artist-call', 'season-exhibits'] }), options())).toHaveLength(1)
    expect(parseMilfordArts(item({ categories: ['art', 'artist-call', 'season-exhibits'] }).replace('MAC BASH', 'Whimsical World Artist Call'), options())).toEqual([])
  })

  it('leaves later saved events alone when the list ends early', async () => {
    vi.useFakeTimers({ now: options().now })
    vi.mocked(politeFetchText).mockResolvedValue(item())
    expect((await new MilfordArtsCouncilScraper().scrape()).listedThrough).toEqual(at('2027-01-09T19:00:00Z'))
    vi.mocked(politeFetchText).mockResolvedValue(item() + '<time class="tribe-events-calendar-list__event-datetime" datetime="2028-06-01"></time>')
    expect((await new MilfordArtsCouncilScraper().scrape()).listedThrough).toBeUndefined()
  })

  it('follows the list to its end, and fails when a page does', async () => {
    vi.useFakeTimers({ now: options().now })
    vi.mocked(politeFetchText).mockImplementation(async url => url.includes('page/2') ? item({ slug: 'two' }) : item() + next)
    expect((await new MilfordArtsCouncilScraper().scrape()).events).toHaveLength(2)
    vi.mocked(politeFetchText).mockImplementation(async (url) => {
      if (url.includes('page/2')) throw new Error('HTTP 500')
      return item() + next
    })
    expect(await new MilfordArtsCouncilScraper().scrape()).toMatchObject({ success: false, events: [] })
  })
})

describe('Yale School of Music', () => {
  const card = ({ slug = 'steve-nelson-quartet', hall = 'Morse Recital Hall', when = 'Jan 22, 7:30PM', series = 'Ellington Jazz Series' } = {}) => `<article about="/events/${slug}" class="node node--type-event"><div class="bg-img" style="background-image: url(https://tess-images.yalespace.org/a%20b.png)"></div><div class="field field--name-field-location">${hall}</div><div class="event-date"> ${when} </div><h2>Steve Nelson Quartet</h2><div class="field field--name-field-production">${series}</div><a href="https://music-tickets.yale.edu/980/27371" class="learn-more"> Tickets </a></article>`

  it('reads a concert and says which hall it is in', () => {
    expect(parseYaleConcerts(card(), options())[0]).toMatchObject({ title: 'Steve Nelson Quartet', startsAt: at('2027-01-23T00:30:00Z'), description: 'Ellington Jazz Series, in Morse Recital Hall.', ticketUrl: 'https://music-tickets.yale.edu/980/27371', sourceUrl: 'https://music.yale.edu/events/steve-nelson-quartet', imageUrl: 'https://tess-images.yalespace.org/a%20b.png' })
  })

  it('says in plain words that a degree recital is by a student', () => {
    expect(parseYaleConcerts(card({ series: 'Recital - MMA' }), options())[0]!.description).toBe('Student recital, in Morse Recital Hall.')
  })

  it('leaves out concerts away from New Haven', () => {
    expect(parseYaleConcerts(card() + card({ slug: 'nyc', hall: 'Carnegie Hall, New York' }), options())).toHaveLength(1)
  })
})

describe('page text', () => {
  it('is not taken for markup', () => {
    const html = event({ sub: 'Tickets &lt;$20, doors &gt; 7' })
    expect(parseWebster(html, options())[0]!.description).toContain('Tickets &lt;$20, doors &gt; 7')
  })
  const event = ({ sub }: { sub: string }) => `<div class="rhpSingleEvent"><a class="url" href="https://thewebsterct.com/event/a/the-webster/"><div id="eventDate">Fri, Jan 08</div></a><a id="eventTitle"><h2>A</h2></a><h4 id="evSubHead">${sub}</h4><span class="rhp-event__time-text--list">Show: 7 pm</span></div>`
})

describe('The Webster', () => {
  const event = ({ date = 'Fri, Jan 08', time = 'Doors: 5:30 pm // Show: 7 pm', room = 'The Webster Underground', slug = 'band' } = {}) => `<div class = "col-12 eventWrapper rhpSingleEvent py-4"><a class="url" href="https://thewebsterct.com/event/${slug}/the-webster/"><div id="eventDate"> ${date}</div><img src="https://thewebsterct.com/a.jpeg" class="eventListImage"/></a><div class="eventTagLine"> Club 90s Presents </div><a id = "eventTitle"><h2> THE BAND </h2></a><h4 id="evSubHead"> with Friends </h4><div class="eventAgeRestriction"> Ages 18 and up </div><span class = "rhp-event__time-text--list"> ${time} </span><a class="venueLink">${room}</a><span class="rhp-event-cta on-sale"><a href="https://www.etix.com/ticket/p/631/x?partner_id=100">Buy Tickets</a></span></div>`

  it('reads a show and its room', () => {
    expect(parseWebster(event(), options())[0]).toMatchObject({ title: 'THE BAND', startsAt: at('2027-01-09T00:00:00Z'), doorsAt: at('2027-01-08T22:30:00Z'), ageRestriction: 'EIGHTEEN_PLUS', description: 'With Friends. In The Webster Underground.', ticketUrl: 'https://www.etix.com/ticket/p/631/x?partner_id=100', sourceEventId: 'v-band' })
  })
})

describe('Black-eyed Sally\'s', () => {
  const night = (day: string, title = 'Jazz Wednesdays', start = '7:00 pm') => `<article class="mec-event-article mec-divider-toggle mec-toggle-202701-mec1"><img src="https://blackeyedsallys.com/wp-content/uploads/2025/05/jazz-wed-300x300.jpg"/><h3 class="mec-event-title"><a href="https://blackeyedsallys.com/events/jazz/">${title}</a></h3><div class="mec-event-description">Live jazz in Hartford every week.</div><span class="mec-start-date-label">${day}</span><span class="mec-start-time">${start}</span> - <span class="mec-end-time">10:00 pm</span></article>`

  it('reads the times people see, not the wrong ones in the page data, and keeps weekly nights apart', () => {
    const nights = parseBlackEyedSallys(night('06 Jan') + night('13 Jan'), options())
    expect(nights.map(n => n.startsAt)).toEqual([at('2027-01-07T00:00:00Z'), at('2027-01-14T00:00:00Z')])
    expect(new Set(nights.map(n => n.sourceEventId)).size).toBe(2)
    expect(parseBlackEyedSallys(night('08 Jan').replace('10:00 pm', '12:30 am'), options())[0]!.endsAt).toEqual(at('2027-01-09T05:30:00Z'))
    expect(nights[0]).toMatchObject({ endsAt: at('2027-01-07T03:00:00Z'), yearGiven: true, description: 'Live jazz in Hartford every week.' })
  })
})

describe('lists that stop after so many', () => {
  afterEach(() => vi.useRealTimers())

  it('do not take down shows past the last one given', async () => {
    vi.useFakeTimers({ now: options().now })
    const sallys = '<article class="mec-event-article mec-toggle-202701-mec1"><h3 class="mec-event-title"><a href="https://blackeyedsallys.com/events/jazz/">Jazz</a></h3><span class="mec-start-date-label">06 Jan</span><span class="mec-start-time">7:00 pm</span></article>'
    vi.mocked(politeFetchText).mockResolvedValue(sallys)
    expect((await new BlackEyedSallysScraper().scrape()).listedThrough).toEqual(at('2027-01-07T00:00:00Z'))
    const seaTea = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', 'name': 'A', 'startDate': '2027-01-07T00:00:00+00:00', 'location': { name: 'Sea Tea Comedy Theater' }, 'url': 'https://seateaimprov.com/event/1/' })}</script>`
    vi.mocked(politeFetchText).mockResolvedValue(seaTea)
    expect((await new SeaTeaComedyTheaterScraper().scrape()).listedThrough).toEqual(at('2027-01-07T00:00:00Z'))
  })

  it('include Squarespace pages, once they have thirty', async () => {
    vi.useFakeTimers({ now: options().now })
    const list = (count: number) => `<div class="eventlist">${Array.from({ length: count }, (_, n) => `<article class="eventlist-event eventlist-event--upcoming"><a class="eventlist-title-link" href="/events/${n}">Band ${n}</a><div class="eventlist-meta"><time class="event-date" datetime="2027-01-${String(n % 28 + 1).padStart(2, '0')}">x</time> 7:00 PM</div></article>`).join('')}</div>`
    vi.mocked(politeFetchText).mockResolvedValue(list(30))
    expect((await new BestVideoScraper().scrape()).listedThrough).toEqual(at('2027-01-29T00:00:00Z'))
    vi.mocked(politeFetchText).mockResolvedValue(list(29))
    expect((await new BestVideoScraper().scrape()).listedThrough).toBeUndefined()
  })
})

describe('Sea Tea Comedy Theater', () => {
  const item = (place: string, extra = {}) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', 'name': 'Show Lab', 'description': 'Sketch comedians & improv teams.', 'startDate': '2026-12-31T01:00:00+00:00', 'endDate': '2026-12-31T02:30:00+00:00', 'location': { name: place }, 'url': 'https://seateaimprov.com/event/2005/', 'image': ['https://img.evbuc.com/a'], 'offers': [{ price: '7.18' }, { price: 0 }], ...extra })}</script>`

  it('lists shows at the theater and leaves out classes at the studios', () => {
    const shows = parseSeaTea(item('Sea Tea Improv Studios') + item('Sea Tea Comedy Theater'), { ...options(), pageUrl: 'https://seateaimprov.com/calendar/' })
    expect(shows).toHaveLength(1)
    expect(shows[0]).toMatchObject({ startsAt: at('2026-12-31T01:00:00Z'), endsAt: at('2026-12-31T02:30:00Z'), coverCharge: 'Free - $7.18', imageUrl: 'https://img.evbuc.com/a' })
  })

  it('keeps several showings with one address elsewhere apart', () => {
    const showing = (startDate: string) => item('Sea Tea Comedy Theater', { startDate, url: 'https://firstnighthartford.org/', endDate: undefined, image: ['/images/a.png'], offers: null })
    const shows = parseSeaTea(showing('2026-12-31T14:00:00+00:00') + showing('2026-12-31T15:00:00+00:00'), { ...options(), pageUrl: 'https://seateaimprov.com/calendar/' })
    expect(new Set(shows.map(s => s.sourceEventId)).size).toBe(2)
    // Typed in by hand, these have the time at the theater marked as UTC
    expect(shows.map(s => s.startsAt)).toEqual([at('2026-12-31T19:00:00Z'), at('2026-12-31T20:00:00Z')])
    expect(shows[1]!.imageUrl).toBe('https://seateaimprov.com/images/a.png')
  })
})

describe('Hungry Tiger', () => {
  const page = (month = 'January 2027') => `<p class="schedule-month">${month}</p><section class="day-card"><h2>Mondays</h2><p>COMEDY OPEN MIC</p></section><section class="day-card"><h2>Fridays</h2><ul><li><span class="event-date-label">Jan 8</span><div class="event-details"><p>JAKE DONALD &amp; RYAN DUNIA <span>HAPPY HOUR 6PM</span></p><p>FREE PIZZA &bull; REDUCED DRINK PRICES</p><p>W.O.W. <span>9:15PM</span></p></div></li></ul></section>`

  it('lists each act with a time, and not the drink prices', () => {
    expect(parseHungryTiger(page(), options()).map(e => [e.title, e.startsAt])).toEqual([['JAKE DONALD & RYAN DUNIA', at('2027-01-08T23:00:00Z')], ['W.O.W.', at('2027-01-09T02:15:00Z')]])
  })

  it('gives an act the same id when its time changes', () => {
    expect(parseHungryTiger(page().replace('9:15PM', '9PM'), options())[1]!.sourceEventId).toBe(parseHungryTiger(page(), options())[1]!.sourceEventId)
  })

  it('reports an act with no time, so that it is not canceled', () => {
    const unread: string[] = []
    parseHungryTiger(page().replace('9:15PM', 'TBA'), options(unread))
    expect(unread).toContain('v-2027-01-08-w-o-w')
  })

  it('goes by the weekday when last year is still in the heading', () => {
    expect(parseHungryTiger(page('January 2026'), options())[0]!.startsAt).toEqual(at('2027-01-08T23:00:00Z'))
  })

  it('reads a date label typed another way, and fails on one it cannot read', () => {
    for (const label of ['Jan 8th', 'JAN 8', 'Fri Jan 8', 'Jan. 8']) expect(parseHungryTiger(page().replace('Jan 8', label), options())).toHaveLength(2)
    expect(() => parseHungryTiger(page().replace('Jan 8', 'Jan 8 & 9'), options())).toThrow()
  })

  it('fails when the month is missing', () => {
    expect(() => parseHungryTiger(page(''), options())).toThrow()
  })
})

describe('Elicit Brewing in Manchester', () => {
  it('takes the place and day off the title', () => {
    const html = '<div role="listitem" class="blog35_item w-dyn-item"><a href="/events/vivid" class="blog35_item-link"><img src="https://cdn.prod.website-files.com/a.png" class="blog35_image"/><div class="blog35_date-wrapper"><div>Jan 9, 2027</div><div>9:00 pm</div></div><h3>Live Music with Vivid | Friday at Elicit Mancheter </h3><div class="text-style-3lines">Vivid hits the stage on January 9th.</div></a></div>'
    expect(parseElicit(html, { ...options(), pageUrl: 'https://www.elicitbrewing.com/manchester/events' })[0]).toMatchObject({ title: 'Live Music with Vivid', startsAt: at('2027-01-10T02:00:00Z'), yearGiven: true, sourceUrl: 'https://www.elicitbrewing.com/events/vivid', description: 'Vivid hits the stage on January 9th.' })
  })
})

describe('Wix events', () => {
  const event = (extra = {}, config = {}) => ({ id: 'e1', title: 'Organ Fairchild', slug: 'organ', status: 0, description: '$20 ADV // $25 DOS\nDoors at 7pm | Music at 8pm\nAll ages & <friends>', mainImage: { url: 'https://static.wixstatic.com/media/a.jpg' }, scheduling: { config: { scheduleTbd: false, startDate: '2027-01-31T01:00:00.000Z', endDate: '2027-01-31T04:00:00.105Z', ...config } }, ...extra })
  const page = (events: object[], hasMore = false) => `<script>{"x":{"events":{"events":${JSON.stringify(events)},"hasMore":${hasMore}}}}</script>`

  it('reads an event', () => {
    expect(parseWixEvents(page([event()]), options())[0]).toMatchObject({ title: 'Organ Fairchild', startsAt: at('2027-01-31T01:00:00Z'), doorsAt: at('2027-01-31T00:00:00Z'), coverCharge: '$20 - $25', ageRestriction: 'ALL_AGES', sourceUrl: 'https://venue.example/event-details/organ', sourceEventId: 'v-wix-e1', description: '$20 ADV // $25 DOS<br>\nDoors at 7pm | Music at 8pm<br>\nAll ages &amp; &lt;friends&gt;', imageUrl: 'https://static.wixstatic.com/media/a.jpg' })
  })

  it('leaves out one with no date yet or that is off, and reports a list that goes on', () => {
    const unread: string[] = []
    const list = [event(), event({ id: 'e2' }, { scheduleTbd: true, startDate: undefined }), event({ id: 'e3', status: 3 })]
    expect(parseWixEvents(page(list), options(unread))).toHaveLength(1)
    expect(unread).toEqual([])
    expect(() => parseWixEvents(page([event()], true), options())).toThrow(/more/i)
  })
})
