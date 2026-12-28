import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What every email the site sends has in common, and the parts of the weekly
// email that the new look changed.

const send = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send } } }))
vi.mock('../../services/alerting', () => ({ reportEmailFailure: vi.fn() }))
vi.stubEnv('NUXT_SESSION_PASSWORD', 'a-test-only-value-that-is-long-enough')
let siteUrl = 'https://x.test'
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl }, emailFrom: 'AroundHere <test@x.test>' }))

const mail = await import('../email')
const { EMAIL_LOGO } = await import('../email-look')

type Message = { html: string; text?: string; subject: string }
const to = 'someone@example.com'
const venue = { name: 'Iron Horse', city: 'Northampton' }
const event = (n: number, over: Record<string, unknown> = {}) => ({
  id: `e${n}`, title: `Show Number ${n}`, slug: `show-${n}`, startsAt: new Date('2027-01-03T01:00:00Z'),
  coverCharge: null, summary: null, eventType: 'MUSIC', imageUrl: null as string | null, venue, artists: [], ...over,
})
const saved = (n: number, over: Record<string, unknown> = {}) => ({ ...event(n, over), title: `Saved ${n}`, slug: `saved-${n}`, status: 'GOING' as const })
const pick = (n: number, over: Record<string, unknown> = {}) => ({ event: event(n, over), explanation: 'Like the bands you follow.' })
const listings = [{ date: new Date('2027-01-03T01:00:00Z'), dayLabel: 'Saturday, Jan 2', events: [
  { time: '8:00 PM', venue: 'Iron Horse', title: 'Local Band', slug: 'local-band', attendanceStatus: 'GOING' as const },
] }]
const weekly = {
  userId: 'u1', areaName: 'the Pioneer Valley', hasTasteProfile: true, isFirstEmail: true, chosenKinds: ['COMEDY'],
  otherKinds: { text: 'Also this week: Games (2).', path: '/?types=GAMES' },
  favoriteArtistEvents: [pick(1)], weekendPicks: [pick(2, { imageUrl: 'https://img.test/a.jpg' })], comingUpPicks: [pick(3)],
  upcomingAttendanceEvents: [saved(1), { ...saved(2), status: 'INTERESTED' as const }], fullWeekendListings: listings,
}

const senders: Record<string, () => Promise<unknown>> = {
  'confirm address': () => mail.sendConfirmAddressEmail(to, 'https://x.test/link'),
  'sign-in link': () => mail.sendMagicLinkEmail(to, 'https://x.test/link'),
  'password reset': () => mail.sendPasswordResetEmail(to, 'https://x.test/link'),
  'change of address': () => mail.sendEmailChangeEmail(to, 'https://x.test/link'),
  'artist alert': () => mail.sendFavoriteNotificationEmail(to, { userId: 'u1', events: [{ ...event(1), matchedArtists: ['A'] }], moreCount: 2 }),
  'weekly': () => mail.sendRecommendationEmail(to, weekly),
  'choose your area': () => mail.sendAreaPromptEmail(to, { userId: 'u1', upcomingAttendanceEvents: [saved(1)] }),
  'event approved': () => mail.sendSubmissionStatusEmail(to, { eventTitle: 'A <Show>', eventSlug: 'a-show', status: 'APPROVED' }),
  'event not approved': () => mail.sendSubmissionStatusEmail(to, { eventTitle: 'A <Show>', eventSlug: 'a-show', status: 'REJECTED' }),
  'event report': () => mail.sendEventReportAdminEmail(to, { eventTitle: 'A <Show>', eventSlug: 'a-show', reason: 'Wrong date', message: '<b>hi</b>' }),
  'event submission': () => mail.sendEventSubmissionAdminEmail(to, { eventTitle: 'A <Show>', submitterEmail: 'p@example.com', date: 'Jan 2', location: 'Here' }),
  'venue submission': () => mail.sendVenueModeratorSubmissionEmail(to, { eventTitle: 'A <Show>', submitterEmail: 'p@example.com', date: 'Jan 2', venueName: 'The <Room>', venueSlug: 'the-room' }),
}

async function message(run: () => Promise<unknown>): Promise<Message> {
  await run()
  expect(send).toHaveBeenCalledOnce()
  return send.mock.lastCall![0]
}
const week = (over: Partial<Parameters<typeof mail.sendRecommendationEmail>[1]> = {}) =>
  message(() => mail.sendRecommendationEmail(to, { ...weekly, ...over }))

beforeEach(() => {
  vi.clearAllMocks()
  send.mockResolvedValue({ data: { id: 'm1' }, error: null })
})

it('covers every email there is', () => {
  const sending = Object.keys(mail).filter(name => name.startsWith('send'))
  // Approved and not approved come from one sender
  expect(Object.keys(senders)).toHaveLength(sending.length + 1)
})

describe.each(Object.entries(senders))('the %s email', (_name, run) => {
  it("uses only the site's own colours", async () => {
    const css = readFileSync(resolve(process.cwd(), 'app/assets/css/look.css'), 'utf8')
    const light = css.slice(0, css.indexOf('.dark {')).match(/#[0-9a-f]{6}\b/g)!
    const { html } = await message(run)
    const used = [...new Set(html.replace(/&#\d+;/g, '').match(/#[0-9a-f]{3,8}\b(?=[;"\s])/gi))]
    expect(used.length).toBeGreaterThan(3)
    expect(used.filter(colour => !light.includes(colour.toLowerCase()))).toEqual([])
  })

  it('has one main heading, a title, and a logo mail programs can show', async () => {
    const { html, subject } = await message(run)
    expect(html.match(/<h1[ >]/g)).toHaveLength(1)
    expect(html).toMatch(/<title>[^<]+<\/title>/)
    expect(subject).not.toContain('!')
    expect(html).toContain(`src="https://x.test/${EMAIL_LOGO}"`)
    expect(html).toContain('alt="AroundHere.live"')
    expect(html).not.toContain('.svg')
  })

  it('writes what people typed as text', async () => {
    const { html } = await message(run)
    for (const raw of ['<Show>', '<Room>', '<b>hi']) expect(html).not.toContain(raw)
  })
})

describe('the logo', () => {
  it('is sharp on a phone: at least three times the size it is shown at', () => {
    const png = readFileSync(resolve(process.cwd(), 'public', EMAIL_LOGO))
    const shownAt = Number(/<img[^>]*EMAIL_LOGO[^>]*height="(\d+)"/.exec(readFileSync(resolve(process.cwd(), 'server/utils/email-look.ts'), 'utf8'))![1])
    expect(png.readUInt32BE(20)).toBeGreaterThanOrEqual(shownAt * 3)
    expect(png.length).toBeLessThan(60_000)
  })

  it('has an address of its own, since mail apps go on showing the picture they saved from an address', () => {
    const png = readFileSync(resolve(process.cwd(), 'public', EMAIL_LOGO))
    expect(EMAIL_LOGO).toContain(createHash('sha256').update(png).digest('hex').slice(0, 8))
  })
})

describe('saved events in an email', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => saved(i + 1))

  it('are all shown when there are six or fewer', async () => {
    const { html, text } = await week({ upcomingAttendanceEvents: many(6) })
    for (const body of [html, text!]) {
      expect(body).toContain('Saved 6')
      expect(body).not.toContain('/account/saved')
    }
  })

  it('stop at the first six, with a link to the rest', async () => {
    const { html, text } = await week({ upcomingAttendanceEvents: many(9) })
    for (const body of [html, text!]) {
      expect(body).toContain('Saved 6')
      expect(body).not.toContain('Saved 7')
      expect(body).toContain('3 more')
      expect(body).toContain('https://x.test/account/saved')
    }
  })

  it('stop at six when asking someone to choose an area too', async () => {
    const { html, text } = await message(() => mail.sendAreaPromptEmail(to, { userId: 'u1', upcomingAttendanceEvents: many(7) }))
    for (const body of [html, text!]) {
      expect(body).not.toContain('Saved 7')
      expect(body).toContain('1 more')
    }
  })
})

describe('an event in the weekly email', () => {
  it('shows its picture as a picture, which every mail program can draw', async () => {
    const { html } = await week()
    expect(html).toContain('<img src="https://img.test/a.jpg"')
    expect(html).not.toContain('background-image: url')
    expect(html).not.toContain('position: absolute')
  })

  it.each(['/uploads/a.jpg', 'data:image/png;base64,AA', "https://img.test/a.jpg');x"])('is safe with the picture address %s', async (imageUrl) => {
    const { html } = await week({ weekendPicks: [pick(2, { imageUrl })] })
    expect(html).not.toContain('src="/uploads')
    expect(html).not.toContain('data:image')
    expect(html).not.toContain("a.jpg')")
  })

  it('puts big posters on phones for the weekend picks alone', async () => {
    const pic = { imageUrl: 'https://img.test/a.jpg' }
    const { html } = await week({ favoriteArtistEvents: [pick(1, pic)], weekendPicks: [pick(2, pic), pick(4)], comingUpPicks: [pick(3, pic)] })
    const stacked = html.match(/<tr class="poster-row"[^>]*>.*?<\/tr>/gs) ?? []
    // One with no poster keeps its date beside it
    expect(stacked).toHaveLength(1)
    expect(stacked[0]).toContain('Show Number 2')
    const phone = html.slice(html.indexOf('@media only screen'), html.indexOf('</style>'))
    // Inside a table laid out as one, a stacked row is squeezed into the date column of a row beside it
    expect(html.match(/<table class="poster-rows"/g)).toHaveLength(1)
    expect(phone).toMatch(/\.poster-rows, \.poster-rows tbody[^{]*\{ display: block !important; width: 100% !important; \}/)
    expect(phone).toMatch(/\.poster-row img \{[^}]*width: auto !important; max-width: 100% !important; max-height: 420px !important/)
  })

  it('says why it was picked, except for an artist the person follows', async () => {
    const { html } = await week({ comingUpPicks: [] })
    expect(html.match(/Like the bands you follow\./g)).toHaveLength(1)
  })
})

it('gives an artist alert with no picture the full width beside ones that have one', async () => {
  const show = (n: number, imageUrl: string | null) => ({ ...event(n, { imageUrl }), matchedArtists: ['A'] })
  const { html } = await message(() => mail.sendFavoriteNotificationEmail(to, { userId: 'u1', events: [show(1, 'https://img.test/a.jpg'), show(2, null)], moreCount: 0 }))
  expect(html).toMatch(/<td colspan="2"[^>]*><a [^>]*>Show Number 2</)
  expect(html).toMatch(/<td style[^>]*><a [^>]*>Show Number 1</)
})

describe('the weekly subject and opening', () => {
  it('count one pick as one', async () => {
    const { subject, html } = await week({ favoriteArtistEvents: [], comingUpPicks: [], upcomingAttendanceEvents: [] })
    expect(subject).toBe('This week: 1 pick for you + 1 event')
    expect(html).toContain('1 event picked for you')
  })
})

describe('the size of a weekly email, which Gmail cuts off at about 102 KB', () => {
  const long = (n: number) => ({ title: 'A Fairly Long Event Title With Two Special Guests and a Late Set', slug: `a-fairly-long-event-title-with-two-special-guests-${n}`, imageUrl: `https://images.example.com/${'x'.repeat(120)}.jpg`, venue: { name: 'Springfield Performing Arts Ventures', city: 'Springfield' } })
  const picks = (n: number) => Array.from({ length: n }, (_, i) => ({ event: event(i, long(i)), explanation: 'é'.repeat(160) }))
  const days = (perDay: number) => Array.from({ length: 8 }, (_, d) => ({
    date: new Date('2027-01-03T01:00:00Z'), dayLabel: `Wednesday, Jan ${d + 1}`,
    events: Array.from({ length: perDay }, (_, i) => ({ time: '10:30 PM', venue: 'Springfield Performing Arts Ventures', kind: 'Workshop', title: `Day ${d + 1} Number ${i} ${long(i).title}`, slug: long(i).slug })),
  }))
  const full = (perDay: number, artists: number) => ({
    favoriteArtistEvents: picks(artists), weekendPicks: picks(6), comingUpPicks: picks(6),
    upcomingAttendanceEvents: Array.from({ length: 30 }, (_, i) => ({ ...saved(i, long(i)), ...long(i) })),
    fullWeekendListings: days(perDay),
  })
  beforeEach(() => { siteUrl = 'https://aroundhere.live' })
  afterEach(() => { siteUrl = 'https://x.test' })

  it.each([[23, 6], [23, 60], [100, 60]])('never reaches it, with %i events a day and %i shows by followed artists', async (perDay, artists) => {
    const { html } = await week(full(perDay, artists))
    expect(Buffer.byteLength(html)).toBeLessThan(101_000)
    expect(html).toContain('/unsubscribe?token=')
  })

  it('leaves out the last events of the week first, and says how many', async () => {
    const { html, text } = await week(full(40, 6))
    const shown = html.match(/class="listing-title"/g)!.length
    expect(shown).toBeGreaterThan(60)
    expect(html).toContain('Day 1 Number 39')
    expect(html).not.toContain('Day 8 Number 39')
    expect(html).toContain(`And ${320 - shown} more this week.`)
    // No heading for a day with nothing under it
    expect(html.match(/<h3 /g)!.length).toBe(html.match(/<table class="listing-table"/g)!.length)
    // The plain text has no such limit
    expect(text).toContain('Day 8 Number 39')
  })

  it('still shows what fits when titles are absurdly long', async () => {
    const data = full(23, 6)
    for (const day of data.fullWeekendListings) for (const e of day.events) e.title = 'x'.repeat(2000)
    const { html } = await week(data)
    expect(html.match(/class="listing-title"/g)!.length).toBeGreaterThan(15)
    expect(Buffer.byteLength(html)).toBeLessThan(101_000)
  })

  it('leaves out a picture whose address would take up the email', async () => {
    const { html } = await week({ weekendPicks: [pick(2, { imageUrl: `https://img.test/${'x'.repeat(2000)}.jpg` })] })
    expect(html).not.toContain('https://img.test/')
  })

  it('says nothing is left out when nothing is', async () => {
    expect((await week()).html).not.toContain('more this week')
  })
})

it('shows a dozen shows by followed artists at most, and says how many more', async () => {
  const { html } = await week({ favoriteArtistEvents: Array.from({ length: 15 }, (_, i) => pick(100 + i)) })
  expect(html).toContain('Show Number 111')
  expect(html).not.toContain('Show Number 112')
  expect(html).toContain('And 3 more.')
})

it('keeps the bar behind the logo dark where a phone in dark mode turns dark colours light', async () => {
  const { html } = await week()
  // Gmail swaps a background colour but leaves a background image alone
  expect(html).toMatch(/<td class="email-pad" style="background-color: (#[0-9a-f]{6}); background-image: linear-gradient\(\1, \1\);[^"]*">\s*<a [^>]*><img src="[^"]*around-here-logo-email-\w+\.png"/)
})

it('underlines its links for real, since Outlook ignores a line drawn as a border', async () => {
  const { html } = await week()
  expect(html).toMatch(/<a href="https:\/\/x\.test\/account\/profile" style="[^"]*text-decoration: underline[^"]*"><span[^>]*>Change or add areas<\/span><\/a>/)
})
