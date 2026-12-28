import { describe, it, expect } from 'vitest'
import { findStartTime, pageLines } from '../page-times'

// Lines copied from marigold.org event pages
describe('findStartTime', () => {
  it.each([
    ['a show time after @', ['Doors @ 7 PM', 'Show @ 8 PM⁣'], '20:00'],
    ['doors, show and a later part on one line', ['Doors 7PM | Show 8PM | Ball 9:30PM | $20 | 21+'], '20:00'],
    ['a start written as "Show starts"', ['Doors open @ 5:00 PM', 'Show starts @ 8:00 PM'], '20:00'],
    ['a range with one pm', ['Bar & Kitchen open 5PM', 'Show 7-10pm'], '19:00'],
    ['a range with spaces and a long dash', ['Bar & Kitchen open 5PM', 'Music 7 – 9pm'], '19:00'],
    ['an afternoon range in a sentence', ['Bar & Kitchen open @ 12PM', 'Bluegrass Jam from 3-5PM'], '15:00'],
    ['a range with no am or pm', ['join us for a fun evening from 7:00 to 9:00 for our 3rd Sunday'], '19:00'],
    ['a single time in a sentence', ['we kick off promptly at 3:00 with Chariots and finish at 5:00'], '15:00'],
    ['a show time over one in the description', ['hitting the stage at 7pm!', 'Doors at 12pm', 'Show at 7:30pm'], '19:30'],
    ['the older Doors | Music format', ['Doors: 7pm | Music: 8pm'], '20:00'],
    ['a show time with no am or pm', ['Doors: 7 | Show: 8:30'], '20:30'],
    ['a range across noon', ['Brunch from 11-1pm'], '11:00'],
    ['doors when nothing else is given', ['Doors at 6:30 PM', 'Bar & Kitchen open 5PM'], '18:30'],
    // Line from a zincbar.com event description
    ['the first of two showtimes', ['Showtimes: 7:30 PM & 9:30 PM | Tickets: $35 at the door'], '19:30'],
    ['a show time written as one word', ['Showtime: 8pm'], '20:00'],
  ])('reads %s', (_, lines, expected) => {
    const time = findStartTime(lines)
    expect(time && `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}`).toBe(expected)
  })

  it.each([
    ['only bar hours', ['Saturday, December 26th', 'Bar & Kitchen open 12PM']],
    ['dates, prices and ages', ['Thursday December 31st', '$10-15 Sliding Scale', '21+', 'Show 2 of 3', 'since 1998']],
    ['no text', []],
  ])('finds nothing in %s', (_, lines) => {
    expect(findStartTime(lines)).toBeNull()
  })
})

it('reads a line with thousands of spaces quickly', () => {
  const started = Date.now()
  expect(findStartTime([`show${' '.repeat(3000)}x`])).toBeNull()
  expect(findStartTime([`Show${' '.repeat(3000)}8pm`])).toEqual({ hours: 20, minutes: 0 })
  expect(Date.now() - started).toBeLessThan(500)
})

describe('pageLines', () => {
  it('splits on blocks and line breaks, and leaves out menus and other events', () => {
    const html = `<body><nav>Show 1pm</nav><div class="wonderplugingridgallery">Show 2pm</div>
      <h3>📅 Saturday, December 19th<br>Doors @ 7 PM<br>Show @ <b>8</b> PM</h3><p>Join us</p></body>`
    expect(pageLines(html)).toEqual(['📅 Saturday, December 19th', 'Doors @ 7 PM', 'Show @ 8 PM', 'Join us'])
  })
})
