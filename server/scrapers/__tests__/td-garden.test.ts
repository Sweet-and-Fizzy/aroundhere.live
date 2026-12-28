import { describe, expect, it } from 'vitest'
import { fetchGardenList, isGardenSport, parseGardenDetail, parseGardenList } from '../venues/td-garden'

const timezone = 'America/New_York'
const options = { timezone, idPrefix: 'td-garden', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-28T17:00:00Z') }
const month = (name: string) => `<span class="m-date__month">${name} </span>`
const day = (n: number) => `<span class="m-date__day"> ${n}</span>`
const year = (n: number) => `<span class="m-date__year">, ${n}</span>`
const single = `<span class="m-date__singleDate">${month('March')}${day(5)}${year(2027)}</span>`
const card = ({ slug = 'a-band', title = 'A Band ', cls = 'homepage_sidebar', date = single } = {}) => `
  <div class="eventItemWrapperEvent"><div class="eventItem entry ${cls} clearfix">
    <div class="thumb"><a href="https://www.tdgarden.com/events/detail/${slug}"><img src="https://www.tdgarden.com/assets/img/a.jpg"></a></div>
    <div class="date ">${date}</div>
    <h3 class="title "><a href="https://www.tdgarden.com/events/detail/${slug}"><span>${title}</span></a></h3></div></div>`

describe('the TD Garden list', () => {
  it('gives each listing with its first day', () => {
    expect(parseGardenList(card({ title: 'Tom &amp; Ann ' }))).toEqual([{
      url: 'https://www.tdgarden.com/events/detail/a-band', title: 'Tom & Ann', firstDay: '2027-03-05', team: false, imageUrl: 'https://www.tdgarden.com/assets/img/a.jpg',
    }])
  })

  it('reads a run of days, in one month, over two, or over New Year', () => {
    const run = (from: string, to: string) => `<span class="m-date__rangeFirst">${from}</span> – <span class="m-date__rangeLast">${to}</span>`
    const firstDay = (date: string) => parseGardenList(card({ date }))[0]!.firstDay
    expect(firstDay(run(month('February') + day(17), day(21) + year(2027)))).toBe('2027-02-17')
    expect(firstDay(run(month('March') + day(31), month('April') + day(4) + year(2027)))).toBe('2027-03-31')
    expect(firstDay(run(month('December') + day(30), month('January') + day(2) + year(2028)))).toBe('2027-12-30')
    expect(firstDay(run(month('December') + day(30) + year(2027), month('January') + day(2) + year(2028)))).toBe('2027-12-30')
  })

  it('fails on a listing with no name, which would otherwise be taken down', () => {
    expect(() => parseGardenList(card({ title: '' }))).toThrow('could not be read')
  })

  it('keeps one whose date is not set, such as a playoff game', () => {
    expect(parseGardenList(card({ date: 'TBA' }))[0]!.firstDay).toBeUndefined()
  })

  it('knows the sports, by team, by the site\'s own filing and by title', () => {
    const [team] = parseGardenList(card({ cls: 'alt bruins', title: 'Bruins at Home' }))
    const [filed] = parseGardenList(card({ slug: 'bulls', title: 'Professional Bull Riders' }))
    expect(isGardenSport(team!, new Set())).toBe(true)
    expect(isGardenSport(filed!, new Set([filed!.url]))).toBe(true)
    const named = (title: string) => isGardenSport(parseGardenList(card({ title }))[0]!, new Set())
    for (const title of ['Boston Fleet vs. Vancouver Goldeneyes', 'The Dunkin\' Women\'s Beanpot Championship', '11th Annual BFit Challenge', 'A Foundation Invitational']) expect(named(title)).toBe(true)
    for (const title of ['Hans Zimmer Live', 'Dancing With The Stars', 'Disney On Ice', 'Queens of the Stone Age']) expect(named(title)).toBe(false)
  })

  it('is read until an empty answer, whatever size the site makes its pages', async () => {
    const asked: string[] = []
    const answers = [card() + card({ slug: 'b' }), card({ slug: 'c' }), '']
    const list = await fetchGardenList(0, async (url) => {
      asked.push(new URL(url).pathname)
      return answers.shift()
    })
    expect(list.map(item => item.url.split('/').pop())).toEqual(['a-band', 'b', 'c'])
    expect(asked).toEqual(['/events/events_ajax/0', '/events/events_ajax/2', '/events/events_ajax/3'])
  })

  it('fails when an answer is not a list, or the list never ends', async () => {
    await expect(fetchGardenList(0, async () => ({ error: 1 }))).rejects.toThrow('not a list')
    await expect(fetchGardenList(0, async () => '<p>Sorry</p>')).rejects.toThrow('not a list')
    await expect(fetchGardenList(0, async () => card())).rejects.toThrow('more than')
  })
})

const showing = (id: number, date: string, time = '@ 8:00 PM', ticket = `https://www.ticketmaster.com/event/${id}?a=1&amp;b=2`) => `
  <li id="showing_${id}" class="listItem"><span class="buttons cell mobile">${ticket && `<a href="${ticket}" class="tickets onsalenow">Buy Tickets</a>`}<a href="https://www.ticketmaster.com/event/park" class="buy_parking">Buy Parking</a></span>
  <span class="date_time_cell"><span class="cell"><span class="m-date__singleDate">${date}<span class="m-date__weekday"> - Monday</span></span></span><span class="time cell">${time}</span></span></li>`
const detail = (showings: string, doors = 'All doors open at 7:00 PM') => `
  <ul class="eventDetailList"><li class="item sidebar_event_doors"><div class="label">Doors</div>${doors}</li></ul>
  <div class="event_showings"><ul class="list">${showings}</ul></div>
  <div class="event_description"><p>First headline tour across North America.</p><script>x()</script></div>`

describe('a TD Garden event page', () => {
  const [listing] = parseGardenList(card())

  it('gives an event for each showing', () => {
    const events = parseGardenDetail(detail(showing(1311, month('March') + day(5) + year(2027)) + showing(1312, month('March') + day(15) + year(2027))), listing!, options)
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({
      title: 'A Band',
      startsAt: new Date('2027-03-06T01:00:00Z'),
      doorsAt: new Date('2027-03-06T00:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ticketUrl: 'https://www.ticketmaster.com/event/1311?a=1&b=2',
      sourceUrl: listing!.url,
      sourceEventId: 'td-garden-showing-1311',
      imageUrl: listing!.imageUrl,
    })
    expect(events[0]!.description).toContain('First headline tour')
    expect(events[0]!.description).not.toContain('x()')
    // After the clocks change
    expect(events[1]!.startsAt).toEqual(new Date('2027-03-16T00:00:00Z'))
  })

  it('gives the doors only when they fit the showing', () => {
    const when = month('March') + day(5) + year(2027)
    expect(parseGardenDetail(detail(showing(1, when, '@ 11:00 AM')), listing!, options)[0]!.doorsAt).toBeUndefined()
    expect(parseGardenDetail(detail(showing(1, when), ''), listing!, options)[0]!.doorsAt).toBeUndefined()
  })

  it('says when the time is not known', () => {
    const [event] = parseGardenDetail(detail(showing(1, month('March') + day(5) + year(2027), '')), listing!, options)
    expect(event).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-03-06T01:00:00Z') })
  })

  it('leaves out showings that are over', () => {
    expect(parseGardenDetail(detail(showing(1, month('December') + day(27) + year(2026))), listing!, options)).toEqual([])
  })

  it('fails when it has no showings', () => {
    expect(() => parseGardenDetail('<p>New layout</p>', listing!, options)).toThrow('no showings')
    expect(() => parseGardenDetail(detail(showing(1, 'TBA')), listing!, options)).toThrow('could not be read')
  })
})
