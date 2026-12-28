import { describe, expect, it } from 'vitest'
import { cardWhen, eventIsOver, priceAndAge, sayTheSame, shortDay, tidyDescription, wayBack, whenLine } from '../eventPage'

describe('the way back from an event', () => {
  const event = {
    venue: { name: 'Toad\'s Place', slug: 'toads-place' },
    eventArtists: [{ artist: { name: 'Blizzard Tour', slug: 'blizzard-tour' } }],
  }

  it('names the page the visitor came from', () => {
    expect(wayBack('/', event)).toBe('Back to events')
    expect(wayBack('/?date=weekend&genres=jazz', event)).toBe('Back to events')
    expect(wayBack('/venues/toads-place', event)).toBe('Back to Toad\'s Place')
    expect(wayBack('/venues/toads-place?past=1#list', event)).toBe('Back to Toad\'s Place')
    expect(wayBack('/artists/blizzard-tour', event)).toBe('Back to Blizzard Tour')
    expect(wayBack('/account/saved', event)).toBe('Back to saved events')
  })

  it('is none for other pages, other sites and a first visit', () => {
    for (const path of ['/events/another-show', '/venues/iron-horse', '/artists/someone-else', '/venues', null, undefined]) expect(wayBack(path, event)).toBeNull()
    expect(wayBack('/venues/toads-place', { venue: null })).toBeNull()
    expect(wayBack('/venues/toads-place', null)).toBeNull()
  })
})

describe('whether the description already says what the summary says', () => {
  it('is true when the description holds the summary, ignoring markup, case and spacing', () => {
    expect(sayTheSame('Jazz trio plays standards.', '<p>Jazz trio   plays standards.</p><p>Doors at 7.</p>')).toBe(true)
  })

  it('is false when the summary says more than the description', () => {
    expect(sayTheSame('A long night of jazz standards with the trio', 'JAZZ standards')).toBe(false)
  })

  it('is false when they differ, or one is missing', () => {
    expect(sayTheSame('Indie rock from Western Mass.', 'Hailing from Western Massachusetts, the band...')).toBe(false)
    expect(sayTheSame(null, 'Something')).toBe(false)
    expect(sayTheSame('Something', '')).toBe(false)
  })
})

describe('the price and age line', () => {
  it('joins what is known with a comma', () => {
    expect(priceAndAge('$19.80', 'ALL_AGES')).toBe('$19.80, All ages')
    expect(priceAndAge('$20', 'TWENTY_ONE_PLUS')).toBe('$20, 21+')
    expect(priceAndAge(null, 'EIGHTEEN_PLUS')).toBe('18+')
    expect(priceAndAge(null, 'SIXTEEN_PLUS')).toBe('16+')
    expect(priceAndAge('Free', null)).toBe('Free')
  })

  it('is empty when neither is known', () => {
    expect(priceAndAge(null, null)).toBe('')
    expect(priceAndAge('', 'UNKNOWN')).toBe('')
  })
})

describe('the short day under a suggested event', () => {
  it('gives the weekday, month and day in the venue time zone', () => {
    // 11pm in New York on the 26th is already the 27th in UTC
    expect(shortDay('2026-12-27T04:00:00.000Z', 'America/New_York')).toBe('Sat, Dec 26')
  })
})

describe('the line saying when', () => {
  const base = { date: 'Friday, April 16, 2027', time: '8:00 PM', timeUnknown: false, end: null, endDate: null, doors: null }

  it('gives the date, start, end and doors', () => {
    expect(whenLine({ ...base, end: '11:00 PM', doors: '7:00 PM' })).toBe('Friday, April 16, 2027, 8:00 PM to 11:00 PM, doors 7:00 PM')
  })

  it('names the day of an end that falls on another day', () => {
    expect(whenLine({ ...base, end: '1:00 AM', endDate: 'Saturday, April 17' })).toBe('Friday, April 16, 2027, 8:00 PM to Saturday, April 17, 1:00 AM')
  })

  it('leaves out the end when the start is not known', () => {
    expect(whenLine({ ...base, time: null, end: '11:59 PM', endDate: 'Saturday, April 17' })).toBe('Friday, April 16, 2027')
    expect(whenLine({ ...base, time: 'Time not confirmed', timeUnknown: true, end: '11:00 PM' })).toBe('Friday, April 16, 2027, Time not confirmed')
  })
})

describe('the day and time on a suggested event', () => {
  it('gives the time after the day when it is known', () => {
    expect(cardWhen('Sat, Dec 26', '8:00 PM')).toBe('Sat, Dec 26, 8:00 PM')
  })

  it('gives only the day when the time is not known', () => {
    expect(cardWhen('Sat, Dec 26', null)).toBe('Sat, Dec 26')
  })
})

describe('tidying the description markup from the venue', () => {
  it('drops paragraphs that hold nothing but space', () => {
    expect(tidyDescription('<p>One.</p><p>&nbsp;</p><p> </p><p><br></p><p>Two.</p>'))
      .toBe('<p>One.</p><p>Two.</p>')
  })

  it('drops empty paragraphs that carry attributes', () => {
    expect(tidyDescription('<p>One.</p><p dir="ltr"><br /></p><p>Two.</p>')).toBe('<p>One.</p><p>Two.</p>')
  })

  it('turns a run of line breaks into one', () => {
    expect(tidyDescription('<h4>Founded in 2022. <br><br>Made possible by donors.</h4>'))
      .toBe('<h4>Founded in 2022. <br>Made possible by donors.</h4>')
    expect(tidyDescription('A<br />\n<br/>\n<br>B')).toBe('A<br>B')
  })

  it('leaves single line breaks and paragraphs with words alone', () => {
    const html = '<p><strong>Daniel Chong</strong>, violin<br />Ken Hamao, violin</p><p>Doors at 7.</p>'
    expect(tidyDescription(html)).toBe(html)
  })

  it('drops empty blocks of any kind, and the line breaks set between blocks', () => {
    expect(tidyDescription('<div>Can it change the world?</div><br><div>&nbsp;</div><br><div>Jon says yes.</div>'))
      .toBe('<div>Can it change the world?</div><div>Jon says yes.</div>')
    expect(tidyDescription('<p>One.</p>\n<br />\n<h3>Two</h3>')).toBe('<p>One.</p>\n<h3>Two</h3>')
  })

  it('drops blocks that hold only empty inline wrappers', () => {
    expect(tidyDescription('<p>Bach</p>\n<p><span style="font-weight: 400;"> </span></p>\n<p>Intermission</p>'))
      .toBe('<p>Bach</p>\n<p>Intermission</p>')
    expect(tidyDescription('<div>One.</div><div><strong>&nbsp;</strong></div><div>Two.</div>'))
      .toBe('<div>One.</div><div>Two.</div>')
    expect(tidyDescription('<p>One</p><p><span id="more-50205"></span></p>')).toBe('<p>One</p>')
  })

  it('keeps the space an empty inline wrapper held between words', () => {
    expect(tidyDescription('<p>rock<span> </span>roll</p>')).toBe('<p>rock roll</p>')
  })

  it('keeps a line break inside a block', () => {
    expect(tidyDescription('<div>Doors 7<br>Show 8</div>')).toBe('<div>Doors 7<br>Show 8</div>')
  })

  it('drops line breaks left at the end of a paragraph', () => {
    expect(tidyDescription('<p>One.<br></p>')).toBe('<p>One.</p>')
    expect(tidyDescription('<ul><li><div>No drum kits<br>&nbsp;&nbsp;</div></li></ul>'))
      .toBe('<ul><li><div>No drum kits</div></li></ul>')
  })
})

describe('whether an event is over', () => {
  const now = new Date('2026-12-26T23:00:00Z')

  it('is once its end has passed', () => {
    expect(eventIsOver('2026-12-26T18:00:00Z', '2026-12-26T22:00:00Z', now)).toBe(true)
    expect(eventIsOver('2026-12-26T18:00:00Z', '2026-12-27T01:00:00Z', now)).toBe(false)
  })

  it('takes three hours from the start when no end is given', () => {
    expect(eventIsOver('2026-12-26T19:30:00Z', null, now)).toBe(true)
    expect(eventIsOver('2026-12-26T20:30:00Z', null, now)).toBe(false)
  })
})
