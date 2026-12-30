import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { verifyUnsubscribeToken } from '../unsubscribe-token'

// The artist alert as it is actually sent, HTML and plain text.

const SECRET = 'a-test-only-value-that-is-long-enough'
const send = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send } } }))
vi.mock('../../services/alerting', () => ({ reportEmailFailure: vi.fn() }))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://x.test' }, emailFrom: 'AroundHere <test@x.test>' }))

const { sendFavoriteNotificationEmail, sendRecommendationEmail, sendAreaPromptEmail } = await import('../email')

type Sent = { to: string; html: string; text: string; subject: string; headers: Record<string, string> }

const show = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  title: 'Touring Band',
  slug: 'touring-band',
  // 8pm on Saturday 2 January in New York, 7pm in Chicago
  startsAt: new Date('2027-01-03T01:00:00Z'),
  startTimeUnknown: false,
  imageUrl: null as string | null,
  timezone: 'America/New_York',
  venue: { name: 'Iron Horse', city: 'Northampton' },
  matchedArtists: ['Touring Band'],
  ...over,
})

async function alert(events = [show()], moreCount = 0): Promise<Sent> {
  const outcome = await sendFavoriteNotificationEmail('someone@example.com', { userId: 'u1', events, moreCount })
  expect(outcome).toEqual({ success: true })
  expect(send).toHaveBeenCalledOnce()
  const message = send.mock.lastCall![0]
  // Times carry unseen characters so mail programs don't turn them into links
  return { ...message, html: message.html.replaceAll('\u200B', '') }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('NUXT_SESSION_PASSWORD', SECRET)
  send.mockResolvedValue({ data: { id: 'm1' }, error: null })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('unsubscribing from artist alerts without signing in', () => {
  const tokenIn = (text: string, before: string) => new RegExp(`${before}\\?token=([\\w.-]+)`).exec(text)?.[1] ?? ''

  it('has a link in the HTML that turns artist alerts off for this account', async () => {
    const { html } = await alert()
    const token = tokenIn(html, 'href="https://x\\.test/unsubscribe')
    expect(verifyUnsubscribeToken(token, SECRET)).toEqual({ userId: 'u1', kind: 'artist-alerts' })
    expect(html).toMatch(/<a href="https:\/\/x\.test\/unsubscribe\?token=[^"]+"[^>]*>Turn off artist alerts<\/a>/)
  })

  it('has the same link in the plain text', async () => {
    const { text } = await alert()
    const token = tokenIn(text, 'Turn off artist alerts: https://x\\.test/unsubscribe')
    expect(verifyUnsubscribeToken(token, SECRET)).toEqual({ userId: 'u1', kind: 'artist-alerts' })
  })

  it('lets a mail client unsubscribe in one click', async () => {
    const { headers } = await alert()
    const token = tokenIn(headers['List-Unsubscribe']!, '<https://x\\.test/api/unsubscribe')
    expect(headers['List-Unsubscribe']).toMatch(/^<https:\/\/x\.test\/api\/unsubscribe\?token=[^>]+>$/)
    expect(verifyUnsubscribeToken(token, SECRET)).toEqual({ userId: 'u1', kind: 'artist-alerts' })
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
  })

  it('has two links in its footer: the artists the person follows, and turning alerts off', async () => {
    const { html, text } = await alert()
    const footer = html.slice(html.lastIndexOf('Artists you follow') - 200)
    expect(footer).toMatch(/<a href="https:\/\/x\.test\/account\/likes#likes-artists"[^>]*>Artists you follow<\/a>/)
    expect(footer).toMatch(/>Turn off artist alerts<\/a>/)
    expect(text).toContain('Artists you follow: https://x.test/account/likes#likes-artists')
    const why = 'You\'re getting this because you follow these artists. You can turn off artist alerts and keep following them.'
    expect(text.indexOf(why)).toBeGreaterThan(-1)
    expect(text.indexOf(why)).toBeLessThan(text.indexOf('Artists you follow:'))
    const whyHtml = why.replace('\'', '&#039;')
    expect(html.indexOf(whyHtml)).toBeGreaterThan(-1)
    expect(html.indexOf(whyHtml)).toBeLessThan(html.lastIndexOf('Artists you follow'))
    for (const body of [html, text]) {
      expect(body).not.toContain('Manage interests')
      expect(body).not.toContain('Manage preferences')
      expect(body).not.toContain('/settings')
    }
  })

  it('is not sent at all when the link cannot be made', async () => {
    vi.stubEnv('NUXT_SESSION_PASSWORD', '')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const outcome = await sendFavoriteNotificationEmail('someone@example.com', { userId: 'u1', events: [show()], moreCount: 0 })
    expect(outcome.success).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('what an artist alert shows', () => {
  it('lists each show with its venue and a link', async () => {
    const { html, text, subject, to } = await alert()
    expect(to).toBe('someone@example.com')
    expect(subject).toBe('1 new show from your favorite artists')
    for (const body of [html, text]) {
      expect(body).toContain('Touring Band')
      expect(body).toContain('Iron Horse')
      expect(body).toContain('https://x.test/events/touring-band')
      expect(body).toContain('An artist you follow has a new show in your area.')
    }
  })

  it('opens by counting the shows and the artists behind them', async () => {
    const twoByOne = await alert([show(), show({ id: 'e2', slug: 'second' })])
    send.mockClear()
    const twoByTwo = await alert([show(), show({ id: 'e2', slug: 'second', title: 'Other Band', matchedArtists: ['Other Band'] })])
    for (const body of [twoByOne.html, twoByOne.text]) expect(body).toContain('An artist you follow has 2 new shows in your area.')
    for (const body of [twoByTwo.html, twoByTwo.text]) expect(body).toContain('Artists you follow have 2 new shows in your area.')
  })

  it('says which act the person follows only when the title does not already', async () => {
    const own = await alert()
    send.mockClear()
    const bill = await alert([show({ title: 'Touring Band / Local Opener' })])
    for (const body of [own.html, own.text]) {
      expect(body).not.toContain('You follow')
      expect(body).not.toContain('Featuring')
    }
    for (const body of [bill.html, bill.text]) {
      expect(body).toContain('You follow Touring Band')
      expect(body).not.toContain('Featuring')
    }
  })

  it('heads each day the way the weekly email does', async () => {
    const { html, text } = await alert()
    expect(html).toMatch(/<h3 [^>]*>Saturday, Jan 2<\/h3>/)
    expect(text).toContain('SATURDAY, JAN 2\n')
  })

  it('ends with a plain link to all events, not a button', async () => {
    const { html, text } = await alert()
    expect(html).toMatch(/<a href="https:\/\/x\.test\/"[^>]*><span[^>]*>See all events<\/span><\/a>/)
    expect(html).not.toContain('Browse All Events')
    expect(text).toContain('See all events: https://x.test/')
    expect(text).not.toMatch(/browse all events/i)
  })

  it('shows the day and time where the show is', async () => {
    const east = await alert()
    expect(east.html).toContain('Saturday, Jan 2')
    expect(east.html).toContain('8:00 PM')
    expect(east.text).toContain('8:00 PM')

    send.mockClear()
    const central = await alert([show({ startsAt: new Date('2027-01-03T05:30:00Z'), timezone: 'America/Chicago' })])
    for (const body of [central.html, central.text]) {
      expect(body).toMatch(/Saturday, Jan 2/i)
      expect(body).toContain('11:30 PM')
      expect(body).not.toMatch(/Sunday/i)
    }
  })

  it('shows the event image when there is one', async () => {
    const { html } = await alert([show({ imageUrl: 'https://img.test/a.jpg?w=1&h=2' })])
    expect(html).toContain('<img src="https://img.test/a.jpg?w=1&amp;h=2"')
    send.mockClear()
    expect((await alert()).html).not.toContain('<img src="https://img.test')
  })

  it.each([
    ['an address in the page', '/uploads/a.jpg'],
    ['data in place of an address', 'data:image/png;base64,AAAA'],
    ['something that is not an image address', 'javascript:alert(1)'],
  ])('shows no image for %s', async (_label, imageUrl) => {
    const { html } = await alert([show({ imageUrl })])
    expect(html).not.toContain('<img src="/uploads')
    expect(html).not.toContain('data:image')
    expect(html).not.toContain('javascript:')
    expect(html.match(/<img /g)).toHaveLength(1) // the logo
  })

  it('shows an image from a plain http address as well', async () => {
    const { html } = await alert([show({ imageUrl: 'HTTP://img.test/a.jpg' })])
    expect(html).toContain('<img src="HTTP://img.test/a.jpg"')
  })

  it('shows a title, venue and town as text, whatever they contain', async () => {
    const { html } = await alert([show({
      title: 'Rock <b>&</b> "Roll"',
      venue: { name: 'Joe\'s <i>Place</i>', city: 'North<br>ampton' },
      matchedArtists: ['AC<DC>'],
    })])
    expect(html).toContain('Rock &lt;b&gt;&amp;&lt;/b&gt; &quot;Roll&quot;')
    expect(html).toContain('Joe&#039;s &lt;i&gt;Place&lt;/i&gt;')
    expect(html).toContain('North&lt;br&gt;ampton')
    expect(html).toContain('You follow AC&lt;DC&gt;')
    for (const raw of ['<b>', '<i>', '<br>', '<DC>']) expect(html).not.toContain(raw)
  })

  it('says how many more shows are waiting for the next alert', async () => {
    const one = await alert([show()], 1)
    send.mockClear()
    const many = await alert([show()], 7)
    for (const body of [one.html, one.text]) expect(body).toContain('1 more new show will be in your next alert.')
    for (const body of [many.html, many.text]) expect(body).toContain('7 more new shows will be in your next alert.')
  })

  it('says nothing about more when there are none', async () => {
    const { html, text } = await alert()
    expect(html).not.toContain('next alert')
    expect(text).not.toContain('next alert')
  })

  it('keeps to plain copy', async () => {
    const { html, text, subject } = await alert([show(), show({ id: 'e2', slug: 'second' })], 3)
    expect(subject).toBe('2 new shows from your favorite artists')
    const shown = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ')
    for (const body of [text, subject, shown]) {
      expect(body).not.toContain('!')
      expect(body).not.toMatch(/\bregion/i)
    }
  })
})

describe('mail withheld on the dev server', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('DEV_EMAIL_TO', '')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  it('tells the alerts job the alert did not go', async () => {
    const outcome = await sendFavoriteNotificationEmail('someone@example.com', { userId: 'u1', events: [show()], moreCount: 0 })
    expect(outcome).toEqual({ success: false, withheld: true })
    expect(send).not.toHaveBeenCalled()
  })

  it('tells the weekly job the weekly email did not go', async () => {
    const outcome = await sendRecommendationEmail('someone@example.com', {
      userId: 'u1',
      favoriteArtistEvents: [],
      weekendPicks: [],
      comingUpPicks: [],
      hasTasteProfile: false,
      chosenKinds: [],
      otherKinds: null,
      areaName: 'the Pioneer Valley',
      fullWeekendListings: [{ date: new Date('2026-12-26T01:00:00Z'), dayLabel: 'Friday, Dec 25', events: [{ time: '8:00 PM', venue: 'Iron Horse', title: 'Local Band', slug: 'local-band' }] }],
    })
    expect(outcome).toEqual({ success: false, withheld: true })
    expect(send).not.toHaveBeenCalled()
  })

  it('tells the weekly job the request to choose an area did not go', async () => {
    const outcome = await sendAreaPromptEmail('someone@example.com', { userId: 'u1' })
    expect(outcome).toEqual({ success: false, withheld: true })
    expect(send).not.toHaveBeenCalled()
  })

  it('reports a send to an allowed address as sent', async () => {
    vi.stubEnv('DEV_EMAIL_TO', 'someone@example.com')
    const outcome = await sendFavoriteNotificationEmail('someone@example.com', { userId: 'u1', events: [show()], moreCount: 0 })
    expect(outcome).toEqual({ success: true })
    expect(send).toHaveBeenCalledOnce()
  })
})

describe('the links in an artist alert', () => {
  it('say which area the account is in', async () => {
    await sendFavoriteNotificationEmail('someone@example.com', { userId: 'u1', events: [show()], moreCount: 0, areaSlug: 'pioneer-valley' })
    const { html, text } = send.mock.lastCall![0] as Sent
    for (const body of [html, text]) {
      expect(body).toContain('https://x.test/events/touring-band?area=pioneer-valley')
      expect(body).toContain('https://x.test/?area=pioneer-valley')
    }
  })
})
