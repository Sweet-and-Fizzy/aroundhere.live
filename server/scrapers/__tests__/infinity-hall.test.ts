import { describe, expect, it } from 'vitest'
import { parseInfinityList, readInfinityHall, withInfinityDetails } from '../platforms/infinity-hall'

const now = new Date('2026-12-28T17:00:00Z')
const options = (hall: 'hartford' | 'norfolk', unread: string[] = []) => ({ hall, idPrefix: `infinity-${hall}`, timezone: 'America/New_York', now, until: new Date('2027-09-30T00:00:00Z'), unread })

const listing = ({ hall = 'hartford', slug = 'simply-stapleton-2-19-2027', title = 'Simply Stapleton', date = '02-19-2027', time = 'Fri, Feb 19 AT 8 PM', tickets = 'https://www.eventim.us/event/Simply-Stapleton/711833' } = {}) => `
<article data-date=""><div><a href="/Events/${slug}/" class="${hall}"><span>${hall}</span><img src="/Customer-Content/www/Events/Images/Thumb/one.jpg" alt=""/></a></div>
<div><h1>${title}</h1><time datetime="${date}">${time}</time><p></p>
${tickets ? `<a href="${tickets}" class="button" target="_blank">buy&nbsp;tickets</a>` : ''}<a href="/Events/${slug}/" class="button details">details</a><a href="https://www.youtube.com/watch?v=1" class="button sample">watch video</a></div></article>`
// The month calendar further down the page repeats every show, with 8 am for 8 pm
const calendar = '<section class="hartford"><h1>Hartford</h1><article><a href="/Events/simply-stapleton-2-19-2027/"><h1 class="title">Simply Stapleton</h1><time datetime="2027-02-19T08:00:00-04:00">8 pm</time></a></article></section>'
const page = (...listings: string[]) => `<main><div><section data-enddate="2/20/2027">${listings.join('')}</section></div>${calendar}</main>`
const bistro = { hall: 'norfolk', slug: 'ken-morr-live-the-bistro-1-7-2027', title: 'Ken Morr - Live @ the Bistro', date: '01-07-2027', time: 'Thu, Jan 7 AT 6:30 PM', tickets: '' }

const detail = (body = '<h3>Artist Bio</h3><p>A tribute to the music of Chris Stapleton.</p>') => `<div id="content"><a href="/Events/" class="backToCalendar">back to calendar</a><h1>Simply Stapleton<div class="shareIcons"><p>Share this event:</p></div></h1>
<div class="showOverview"><article class="hartford"><h1>Hartford</h1><section><h1>DETAILS</h1><p>Fri, February 19, 2027<br>Hartford, CT<br>Doors: 7 PM<br/>Show: 8 PM</p></section><section><h1>Ticket INFO</h1><p>Public Onsale: 11/20/26 10 AM</p></section><section><h1>GENRE</h1> Country / Rock </section></article>
<div><img id="mainImage" src="/Customer-Content/www/Events/Images/Full/one.png"/></div></div><h2>Simply Stapleton</h2><section class="connect"><h1>Connect with this artist:</h1></section><h3>Video:</h3><div class="videoWrapper"><iframe src="//www.youtube.com/embed/1"></iframe></div>${body}<hr></div>`

describe('parseInfinityList', () => {
  it('gives each hall its own shows', () => {
    const html = page(listing(), listing(bistro))
    expect(parseInfinityList(html, options('hartford')).map(e => e.title)).toEqual(['Simply Stapleton'])
    expect(parseInfinityList(html, options('norfolk')).map(e => e.title)).toEqual(['Ken Morr - Live @ the Bistro'])
  })

  it('reads the date, time, tickets, picture and page', () => {
    const [event] = parseInfinityList(page(listing()), options('hartford'))
    expect(event).toMatchObject({
      startsAt: new Date('2027-02-20T01:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ticketUrl: 'https://www.eventim.us/event/Simply-Stapleton/711833',
      sourceUrl: 'https://www.infinityhall.com/Events/simply-stapleton-2-19-2027/',
      sourceEventId: 'infinity-hartford-simply-stapleton-2-19-2027',
      imageUrl: 'https://www.infinityhall.com/Customer-Content/www/Events/Images/Thumb/one.jpg',
    })
  })

  it('has no ticket link for a show without one, rather than its video', () => {
    expect(parseInfinityList(page(listing(bistro)), options('norfolk'))[0]).toMatchObject({ startsAt: new Date('2027-01-07T23:30:00Z'), ticketUrl: undefined })
  })

  it('takes sales notes off titles, but keeps what matters to someone going', () => {
    const titles = ['Adam Ezra Group *LOW TICKET ALERT*', 'Bronwyn *NEW DATE*', 'Lifehouse *SOLD OUT*', 'Who&#39;s Bad  '].map((title, n) => listing({ title, slug: `s-${n}` }))
    expect(parseInfinityList(page(...titles), options('hartford')).map(e => e.title)).toEqual(['Adam Ezra Group', 'Bronwyn', 'Lifehouse *SOLD OUT*', 'Who\'s Bad'])
  })

  it('leaves out shows at the other places it books, and past ones', () => {
    const html = page(listing(), listing({ hall: 'branford', slug: 'b' }), listing({ hall: 'infinityPresents', slug: 'p' }), listing({ slug: 'old', date: '12-27-2026', time: 'Sun, Dec 27 AT 8 PM' }))
    const unread: string[] = []
    expect(parseInfinityList(html, options('hartford', unread))).toHaveLength(1)
    expect(unread).toEqual([])
  })

  it('reports a show it cannot read, or whose hall it cannot tell, so that it is not canceled', () => {
    for (const bad of [{ time: 'Time to be announced' }, { hall: '' }]) {
      const unread: string[] = []
      parseInfinityList(page(listing(), listing({ slug: 'odd', ...bad })), options('hartford', unread))
      expect(unread).toEqual(['https://www.infinityhall.com/Events/odd/'])
    }
  })

  it('still reads a show that has lost its details button', () => {
    const plain = listing().replace(/<a [^>]*class="button details">details<\/a>/, '')
    expect(plain).not.toContain('details')
    expect(parseInfinityList(page(plain), options('hartford'))).toHaveLength(1)
  })

  it('fails when the page has no list of shows', () => {
    expect(() => parseInfinityList('<main>Down for maintenance</main>', options('hartford'))).toThrow(/no list/i)
    expect(() => parseInfinityList(calendar, options('hartford'))).toThrow(/no list/i)
    expect(() => parseInfinityList(page(listing({ time: '' })), options('hartford'))).toThrow(/could not be read/i)
  })
})

describe('withInfinityDetails', () => {
  const [event] = parseInfinityList(page(listing()), options('hartford'))

  it('adds doors, the larger picture, genres and the text about the artist', () => {
    const full = withInfinityDetails(event!, detail(), 'America/New_York')
    expect(full).toMatchObject({ doorsAt: new Date('2027-02-20T00:00:00Z'), genres: ['Country', 'Rock'], imageUrl: 'https://www.infinityhall.com/Customer-Content/www/Events/Images/Full/one.png' })
    expect(full.description).toContain('A tribute to the music of Chris Stapleton.')
    for (const extra of ['Share this event', 'Onsale', 'Video', 'Connect with', 'back to calendar', 'iframe']) expect(full.description).not.toContain(extra)
  })

  it('has no description when the page has no text of its own', () => {
    expect(withInfinityDetails(event!, detail(''), 'America/New_York').description).toBeUndefined()
  })

  it('reads an age to get in from the text', () => {
    expect(withInfinityDetails(event!, detail('<p>This show is 21+ with valid ID.</p>'), 'America/New_York').ageRestriction).toBe('TWENTY_ONE_PLUS')
  })

  it('fails on a page that is not a show', () => {
    expect(() => withInfinityDetails(event!, '<h1>Oops</h1>', 'America/New_York')).toThrow()
  })
})

describe('readInfinityHall', () => {
  it('opens only its own hall\'s shows, and keeps one whose page fails', async () => {
    const opened: string[] = []
    const list = page(listing(), listing({ slug: 'two', title: 'Two' }), listing(bistro))
    const events = await readInfinityHall(options('hartford'), list, async (url) => {
      opened.push(url)
      if (url.includes('two')) throw new Error('HTTP 500')
      return detail()
    })
    expect(opened).toHaveLength(2)
    expect(events.map(e => [e.title, e.detailsUnread])).toEqual([['Simply Stapleton', undefined], ['Two', true]])
    // The list's picture is tiny, and would replace the large one already saved
    expect(events[1]!.imageUrl).toBeUndefined()
  })
})
