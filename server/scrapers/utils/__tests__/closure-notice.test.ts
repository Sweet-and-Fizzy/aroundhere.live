import { describe, it, expect } from 'vitest'
import { isClosureNotice, titleWithoutStatus } from '../closure-notice'

describe('telling a closure notice from an event', () => {
  it.each([
    // The venue is closed
    '*CLOSED*',
    'Closed',
    'CLOSED FOR CHRISTMAS DAY🎄',
    'CLOSED FOR  CHRISTMAS EVE & CHRISTMAS DAY🎄',
    'CLOSED FOR VACATION, Jan 1 – Jan 11',
    'CLOSED - 4th of July!',
    'Closed on Labor Day',
    'We are closed today',
    'We&#8217;re closed',
    "We'll be closed Monday",
    'We are CLOSED for the Holiday - See you tomorrow July 5th',
    "Friday Community Dinner - CLOSED for New Year's Day",
    'Thanksgiving - CLOSED',
    'Christmas Eve: Closed',
    'Private Event - Closed to the public',
    'Taproom closed for a private event',
    'The Taproom will be closed',
    'Tasting Room Closed',
    'Club Closed - Happy Independence Day!',
    'Club CLOSED Today - Happy Thanksgiving!',
    'HOLIDAY CLOSURE',
    // An event is off
    'Friday Community Dinner Canceled - Merry Christmas!',
    'Friday Community Dinner Cancelled this Week',
    'Hilltop Karaoke CANCELED This Month',
    'Irish Music Listening Session - CANCELED tonight',
    'Trivia Night CANCELLED',
    'Mac & Cheese Mondays (CANCELED)',
    'LEENALCHI [CANCELLED]',
    'CANCELLED - Rory Block',
    'CANCELLED-Sans Souci JGB Tribute',
    'CANCELLED: Guitar Monsters feat. Johnny A.',
    '(CANCELED) Trivia Night',
    'SHOW CANCELLED  Wild Card Wednesday - Phil Roebuck',
    'CANCELLATION: Trivia Night',
    'Hilltop Karaoke - POSTPONED TO NYE!',
    'GYEDU-BLAY AMBOLLEY  [POSTPONED TO 4/23/27]',
    '*POSTPONED*Earl Sweatshirt & MIKE with Surf Gang',
    'POSTPONED (new date tbd) - Old Hat Stringband',
    'To be Rescheduled: Helen Hummel Solo',
    'Thanksgiving – CLOSED',
    'Canceled due to snow',
    'Trivia Night Cancelled due to weather',
  ])('treats "%s" as a notice', (title) => {
    expect(isClosureNotice(title)).toBe(true)
  })

  it.each([
    'Open Mic',
    // "Closed" in a name
    'Behind Closed Doors',
    'Case Closed: A Murder Mystery Dinner',
    'Closed Captioned Screening: Elf',
    'Closed-Captioned Screening: Elf',
    'Closed Circuit w/ Static Bloom',
    'Closed Casket Activities Showcase',
    'Closed Mondays: A Night of Claymation Shorts',
    'Closed Mic Comedy Showcase',
    'Club Closed Sessions: DJ Night',
    'Comedy Night: Closed Mic Showcase',
    'Film Series: Closed Circuit',
    'Closing Night Party',
    // Something else is closed and the event is on
    'Kitchen closed, bar open: DJ Night',
    'Kitchen closed tonight, bar open: DJ Night',
    'Open Mic (sign-ups closed for this week, come watch!)',
    'Sold Out: Registration closed for Songwriting Workshop',
    'Main Street Closed for Block Party & Live Music',
    'Private Event - Bar closed until 9pm, then Karaoke',
    'Jazz Brunch (taproom is closed for brunch seating only)',
    'Taproom closed until 5pm - Live music at 7',
    'Bar closed, patio open: Live Music w/ Joe',
    // "Cancelled" or "postponed" in a name
    'Cancel Culture Comedy Night',
    'The Cancelled Podcast Live with Tana Mongeau & Brooke Schofield',
    'Canceled Comedy Tour',
    'Never Cancelled Comedy Hour',
    "Ain't No Rest: Cancelled Flights Tour",
    'The Postponed Wedding (film)',
    // The event is on
    'NOT CANCELLED! Rain or Shine: Lawn Concert',
    'Pub Quiz - moved indoors, NOT postponed',
    'Dinosaur Jr. (opener cancelled, doors now 8pm)',
    'Dinosaur Jr. (opener cancelled)',
    'Dinner with Jenn - No dinner\\, NYE Celebration! Come celebrate!',
    // The new date of a moved show
    'Tab Benoit (rescheduled from October)',
    'Tab Benoit (postponed from October)',
    'Lucinda Williams - POSTPONED FROM MARCH 3 - NEW DATE',
    'Dar Williams (Rescheduled to this date from May 2)',
    'Tyler Henry - Rescheduled to October 25, 2026',
    'John Denver Christmas feat. Chris Collins & Boulder Canyon *RESCHEDULED*',
  ])('keeps "%s" as an event', (title) => {
    expect(isClosureNotice(title)).toBe(false)
  })
})

describe('the event a notice is about', () => {
  it.each([
    ['Trivia Night CANCELLED', 'Trivia Night'],
    ['CANCELLED - Rory Block', 'Rory Block'],
    ["Friday Community Dinner - CLOSED for New Year's Day", 'Friday Community Dinner'],
    ['Hilltop Karaoke - POSTPONED TO NYE!', 'Hilltop Karaoke'],
    ['POSTPONED (new date tbd) - Old Hat Stringband', 'Old Hat Stringband'],
    ['CANCELLATION: Trivia Night', 'Trivia Night'],
    ['(CANCELED) Trivia Night', 'Trivia Night'],
    ['*CLOSED*', ''],
    ['CLOSED FOR CHRISTMAS DAY', ''],
  ])('"%s" is about "%s"', (title, about) => {
    expect(titleWithoutStatus(title)).toBe(about)
  })
})
