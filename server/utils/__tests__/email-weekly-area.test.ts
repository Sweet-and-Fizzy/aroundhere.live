import { describe, it, expect, vi, beforeEach } from 'vitest'

// The weekly email as it is actually sent, HTML and plain text.

const send = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send } } }))
vi.mock('../../services/alerting', () => ({ reportEmailFailure: vi.fn() }))
vi.stubEnv('NUXT_SESSION_PASSWORD', 'a-test-only-value-that-is-long-enough')
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://x.test' }, emailFrom: 'AroundHere <test@x.test>' }))

const { sendAreaPromptEmail, sendRecommendationEmail } = await import('../email')

const savedEvent = {
  id: 'saved',
  title: 'A Show I Saved',
  slug: 'a-show-i-saved',
  startsAt: new Date('2026-12-26T01:00:00Z'),
  imageUrl: null,
  venue: { name: 'Iron Horse', city: 'Northampton' },
  status: 'GOING' as const,
}
const listings = [{
  date: new Date('2026-12-26T01:00:00Z'),
  dayLabel: 'Friday, Dec 25',
  events: [{ time: '8:00 PM', venue: 'Iron Horse', title: 'Local Band', slug: 'local-band' }],
}]
const nothing = { userId: 'u1', chosenKinds: [] as string[], otherKinds: null, favoriteArtistEvents: [], weekendPicks: [], comingUpPicks: [], hasTasteProfile: false }

async function sent(data: Parameters<typeof sendRecommendationEmail>[1]): Promise<{ html: string; text: string; subject: string }> {
  await sendRecommendationEmail('someone@example.com', data)
  expect(send).toHaveBeenCalledOnce()
  return send.mock.lastCall![0]
}

beforeEach(() => {
  vi.clearAllMocks()
  send.mockResolvedValue({ data: { id: 'm1' }, error: null })
})

describe('the email asking an account with no area to choose one', () => {
  async function prompt(events = [savedEvent]): Promise<{ html: string; text: string; subject: string; headers: Record<string, string> }> {
    await sendAreaPromptEmail('someone@example.com', { userId: 'u1', upcomingAttendanceEvents: events })
    expect(send).toHaveBeenCalledOnce()
    return send.mock.lastCall![0]
  }

  it('has its own subject', async () => {
    expect((await prompt()).subject).toBe('Choose your area for the Wednesday email')
  })

  it('opens with one short line and a link to choose, in the HTML', async () => {
    const { html } = await prompt()
    expect(html).toContain("Pick your area and we'll send what's happening there each Wednesday.")
    expect(html).toMatch(/<a href="https:\/\/x\.test\/choose-area"[^>]*>\s*Choose your area\s*<\/a>/)
  })

  it('opens with one short line and a link to choose, in the plain text', async () => {
    const { text } = await prompt()
    expect(text).toContain("Pick your area and we'll send what's happening there each Wednesday.")
    expect(text).toContain('Choose your area: https://x.test/choose-area')
  })

  it('is not the weekly roundup with pieces missing', async () => {
    const { html, text } = await prompt()
    for (const body of [html, text]) {
      expect(body).not.toContain('Your week')
      expect(body).not.toContain('Welcome to the AroundHere.live Wednesday email')
      expect(body).not.toContain('/account/likes')
      expect(body).not.toContain('See all events')
      expect(body).not.toContain('Listings for')
      expect(body.toUpperCase()).not.toContain("THIS WEEK'S EVENTS")
    }
  })

  it('still shows the events the person saved', async () => {
    const { html, text } = await prompt()
    expect(html).toContain('A Show I Saved')
    expect(text).toContain('A Show I Saved')
    expect(text).toContain('https://x.test/events/a-show-i-saved')
  })

  it('is a complete email when the person has saved nothing', async () => {
    const { html, text } = await prompt([])
    expect(html).toContain('https://x.test/choose-area')
    expect(text).toContain('https://x.test/choose-area')
    expect(text).not.toContain('YOUR SAVED EVENTS')
  })

  it('carries the usual footer and unsubscribe headers', async () => {
    const { html, text, headers } = await prompt()
    expect(html).toContain('https://x.test/unsubscribe?token=')
    expect(text).toContain('Unsubscribe: https://x.test/unsubscribe?token=')
    expect(headers['List-Unsubscribe']).toMatch(/^<https:\/\/x\.test\/api\/unsubscribe\?token=.+>$/)
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
  })

  it('never says "region"', async () => {
    const { html, text } = await prompt()
    expect(html.replace(/<style>[\s\S]*?<\/style>/g, '')).not.toMatch(/\bregion\b/i)
    expect(text).not.toMatch(/\bregion\b/i)
  })
})

describe('the weekly email for an account with an area', () => {
  const withArea = { ...nothing, areaName: 'the Pioneer Valley', fullWeekendListings: listings, isFirstEmail: true }

  it('carries the listings and no request to choose an area', async () => {
    const { html, text } = await sent(withArea)
    for (const body of [html, text]) {
      expect(body).toContain('Local Band')
      expect(body).not.toContain('/choose-area')
    }
  })

  it('says which area the listings are for and how to change it, in the HTML', async () => {
    const { html } = await sent(withArea)
    expect(html).toContain('Listings for the Pioneer Valley.')
    expect(html).toContain('<a href="https://x.test/account/profile"')
    expect(html).toMatch(/<a href="https:\/\/x\.test\/account\/profile"[^>]*><span[^>]*>Change or add areas<\/span><\/a>/)
  })

  it('says which area the listings are for and how to change it, in the plain text', async () => {
    const { text } = await sent(withArea)
    expect(text).toContain('Listings for the Pioneer Valley. Change or add areas: https://x.test/account/profile')
  })

  it('says so every week, not only in the first email', async () => {
    const { html, text } = await sent({ ...withArea, isFirstEmail: false })
    expect(html).toContain('Listings for the Pioneer Valley.')
    expect(text).toContain('Listings for the Pioneer Valley. Change or add areas: https://x.test/account/profile')
  })

  it('writes an area name safely into the HTML', async () => {
    const { html, text } = await sent({ ...withArea, areaName: 'Rock & <Roll>' })
    expect(html).toContain('Listings for Rock &amp; &lt;Roll&gt;.')
    expect(html).toContain('event listings for Rock &amp; &lt;Roll&gt;, plus picks')
    expect(html).not.toContain('<Roll>')
    expect(text).toContain('event listings for Rock & <Roll>, plus picks')
  })

  it('names the area in a first email', async () => {
    const { html, text } = await sent(withArea)
    expect(html).toContain('event listings for the Pioneer Valley')
    expect(text).toContain('event listings for the Pioneer Valley')
  })
})

describe('the listings in the weekly email', () => {
  const week = { ...nothing, areaName: 'the Pioneer Valley', fullWeekendListings: [{ ...listings[0]!, events: [
    ...listings[0]!.events,
    { time: '9:00 PM', venue: 'The Comedy Room', title: 'Stand-up <Night>', slug: 'stand-up', kind: 'Comedy' },
  ] }] }
  const words = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

  it('name the kind beside anything that is not music', async () => {
    const { html, text } = await sent(week)
    expect(words(html)).toContain('Stand-up &lt;Night&gt; Comedy')
    expect(text).toContain('9:00 PM - Stand-up <Night> (Comedy) @ The Comedy Room')
    expect(text).toContain('8:00 PM - Local Band @ Iron Horse')
  })

  it('do not claim to be only music, and offer a way to choose, for someone who has chosen no kinds', async () => {
    const { html, text, subject } = await sent(week)
    expect(subject).toBe('This week: 2 events')
    for (const body of [words(html), text]) {
      expect(body).not.toMatch(/music listings|all the music/i)
      expect(body).toContain('Only want some kinds of event?')
    }
    expect(html).toContain('href="https://x.test/account/likes"')
  })

  it('say they follow the kinds chosen, and what else is on', async () => {
    const { html, text } = await sent({ ...week, chosenKinds: ['COMEDY'], otherKinds: { text: 'Also this week: Games (2).', path: '/?regions=pioneer-valley&types=GAMES' } })
    for (const body of [words(html), text]) {
      expect(body).toContain('Music, plus the kinds of event you chose.')
      expect(body).toContain('Also this week: Games (2).')
      expect(body).not.toContain('Only want some kinds of event?')
    }
    expect(html).toContain('href="https://x.test/?regions=pioneer-valley&amp;types=GAMES"')
    expect(text).toContain('https://x.test/?regions=pioneer-valley&types=GAMES')
  })

  it('say they are the music for someone who chose only that', async () => {
    const { text } = await sent({ ...week, chosenKinds: ['MUSIC'] })
    expect(text).toContain('All the music around your area this week.')
  })
})

it('keeps a busy week small enough that Gmail, which cuts emails off at about 102 KB, shows it all', async () => {
  const busy = Array.from({ length: 180 }, (_, i) => ({
    time: '10:30 PM', venue: 'Springfield Performing Arts Ventures', kind: 'Workshop',
    title: 'A Fairly Long Event Title With Two Special Guests', slug: `a-fairly-long-event-title-with-two-special-guests-2026-12-${i}`,
  }))
  const { html } = await sent({ ...nothing, areaName: 'the Pioneer Valley', fullWeekendListings: [{ ...listings[0]!, events: busy }] })
  // Leaves room for picks and saved events
  expect(html.length).toBeLessThan(80_000)
})

describe('the weekly email for an account that follows other areas too', () => {
  const several = {
    ...nothing,
    areaName: 'Pioneer Valley',
    fullWeekendListings: listings,
    alsoCovers: ['Boston', 'Cambridge & Somerville', 'Brooklyn'],
    otherAreas: [
      { name: 'Boston', path: '/?regions=boston&dateStart=2026-12-23&dateEnd=2026-12-30' },
      { name: 'Cambridge & Somerville', path: '/?regions=cambridge-and-somerville&dateStart=2026-12-23&dateEnd=2026-12-30' },
    ],
  }

  it('says which area is listed in full and which others the picks cover', async () => {
    const { html, text } = await sent(several)
    expect(html).toContain('Listings for Pioneer Valley. Picks and artists you follow also cover Boston, Cambridge &amp; Somerville and Brooklyn.')
    expect(html).toMatch(/<a href="https:\/\/x\.test\/account\/profile"[^>]*><span[^>]*>Change or add areas<\/span><\/a>/)
    expect(text).toContain('Listings for Pioneer Valley. Picks and artists you follow also cover Boston, Cambridge & Somerville and Brooklyn. Change or add areas: https://x.test/account/profile')
  })

  it('links to the week in each of the others', async () => {
    const { html, text } = await sent(several)
    expect(html).toContain('This week in your other areas:')
    expect(html).toMatch(/<a href="https:\/\/x\.test\/\?regions=boston&(amp;)?dateStart=2026-12-23&(amp;)?dateEnd=2026-12-30"[^>]*>(<span[^>]*>)?Boston/)
    expect(html).toContain('Cambridge &amp; Somerville')
    expect(html).not.toContain('Cambridge & Somerville')
    expect(text).toContain('This week in your other areas:\nBoston: https://x.test/?regions=boston&dateStart=2026-12-23&dateEnd=2026-12-30')
  })

  it('groups the picks from each of the others under its name, with its link', async () => {
    const at = (id: string, title: string) => ({ event: { id, title, slug: id, startsAt: new Date('2026-12-26T01:00:00Z'), coverCharge: null, summary: null, eventType: 'MUSIC', imageUrl: null, venue: { name: 'The Venue', city: 'Boston' }, artists: [] }, explanation: 'Loud guitars.' })
    const [boston, cambridge] = several.otherAreas
    const { html, text, subject } = await sent({ ...several, weekendPicks: [at('n', 'Near Band')], otherAreas: [
      { ...boston!, picks: [at('b1', 'Boston Band')] },
      cambridge!,
      { name: 'Brooklyn', path: null, picks: [at('k1', 'Brooklyn Band')] },
    ] })
    expect(subject).toContain('3 picks for you')
    for (const body of [html, text]) {
      const order = ['Near Band', 'icks in Boston', 'Boston Band', 'icks in Brooklyn', 'Brooklyn Band', 'Local Band', 'This week in your other areas'].map(words => body.toLowerCase().indexOf(words.toLowerCase()))
      expect(order).not.toContain(-1)
      expect(order).toEqual([...order].sort((a, b) => a - b))
      expect(body).toContain('Loud guitars.')
      // Linked where its picks are, so not again at the end
      expect(body.match(/regions=boston/g)).toHaveLength(1)
      expect(body.match(/regions=cambridge/g)).toHaveLength(1)
      expect(body).not.toContain('regions=brooklyn')
    }
    expect(html).toContain('See the week in Boston')
    expect(text).toContain('See the week in Boston: https://x.test/?regions=boston')
  })

  it('says artists they follow are playing around their areas', async () => {
    const event = { id: 'f', title: 'A Band I Follow', slug: 'a-band', startsAt: new Date('2026-12-26T01:00:00Z'), coverCharge: null, summary: null, eventType: 'MUSIC', imageUrl: null, venue: { name: 'The Sinclair', city: 'Cambridge' }, artists: [] }
    const { html } = await sent({ ...several, favoriteArtistEvents: [{ event }] })
    expect(html).toContain('Playing around your areas soon.')
  })

  it('still links to them when its own area has nothing on', async () => {
    const { html, text } = await sent({ ...several, fullWeekendListings: [] })
    expect(html).toContain('This week in your other areas:')
    expect(text).toContain('This week in your other areas:')
    for (const body of [html, text]) {
      expect(body).toContain("Here's what's on this week in the other areas you follow.")
      expect(body).not.toContain('happening this week in your area')
    }
  })

  it('does not promise listings for its own area when there are none', async () => {
    const event = { id: 'f', title: 'A Band', slug: 'a-band', startsAt: new Date('2026-12-26T01:00:00Z'), coverCharge: null, summary: null, eventType: 'MUSIC', imageUrl: null, venue: { name: 'The Sinclair', city: 'Cambridge' }, artists: [] }
    const { html, text } = await sent({ ...several, fullWeekendListings: [], favoriteArtistEvents: [{ event }] })
    expect(html).toContain('Here is 1 event picked for you.')
    expect(text).toContain('Here are events picked for you.')
    send.mockClear()
    const saved = await sent({ ...several, fullWeekendListings: [], favoriteArtistEvents: [{ event }], upcomingAttendanceEvents: [savedEvent] })
    expect(saved.html).toContain('You have 1 upcoming event, plus 1 event picked for you.')
    for (const body of [html, text, saved.html, saved.text]) expect(body).not.toContain("the week's listings")
  })

  it('says nothing of other areas to an account with one', async () => {
    const { html, text } = await sent({ ...nothing, areaName: 'Pioneer Valley', fullWeekendListings: listings })
    for (const body of [html, text]) {
      expect(body).not.toContain('other areas')
      expect(body).not.toContain('also cover')
    }
  })
})

describe('the links in the weekly email', () => {
  const pick = { event: { ...savedEvent, id: 'p', title: 'A Pick', slug: 'a-pick', coverCharge: null, summary: null, eventType: null, artists: [] } }
  const everything = {
    ...nothing, areaName: 'the Pioneer Valley', areaSlug: 'pioneer-valley', fullWeekendListings: listings, upcomingAttendanceEvents: [savedEvent],
    favoriteArtistEvents: [pick], weekendPicks: [pick], comingUpPicks: [pick],
    otherAreas: [{ name: 'Boston', path: '/?regions=boston', picks: [pick] }, { name: 'Brooklyn', path: '/?regions=brooklyn' }],
    otherKinds: { text: 'Also this week: Comedy (2).', path: '/?regions=pioneer-valley&types=COMEDY' },
  }

  it('say which area the email was for, so the site opens there without signing in', async () => {
    const { html, text } = await sent(everything)
    for (const body of [html, text]) {
      const events = body.match(/https:\/\/x\.test\/events\/[^"\s<]*/g)!
      expect(events.length).toBeGreaterThanOrEqual(5)
      expect(events.every(url => url.endsWith('?area=pioneer-valley'))).toBe(true)
      expect(body).toContain('https://x.test/?area=pioneer-valley')
      // The logo and "See all events" too
      expect(body).not.toMatch(/https:\/\/x\.test\/?["\s]/)
      // A list elsewhere, from someone whose own area is still this one
      for (const list of ['regions=boston', 'regions=brooklyn', 'regions=pioneer-valley&types=COMEDY']) {
        expect(body.replaceAll('&amp;', '&')).toContain(`https://x.test/?${list}&area=pioneer-valley`)
      }
    }
  })
})
