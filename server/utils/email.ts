import { Buffer } from 'node:buffer'
import { eventTimeLabel } from './event-times'
import { Resend } from 'resend'
import { createCheckedSend, wasWithheld } from './email-send'
import { reportEmailFailure } from '../services/alerting'
import { eventLocationName, eventLocationCity } from '../../shared/utils/eventLocation'
import { AREA_PROMPT_LINE, AREA_PROMPT_LINK, AREA_PROMPT_SUBJECT, areaNoteText, areaPromptUrl, firstEmailIntro, interestsNoteText, listingsNote, otherAreasText, type OtherArea, pickDetailLine, renderOtherAreas, weeklyEmailBlocks } from './email-weekly-blocks'
import { createUnsubscribeToken } from './unsubscribe-token'
import { artistAlertFollowLine, artistAlertIntro } from './email-artist-alert-blocks'
import { button, dayHeading, emailLayout, escapeHtml, eventRow, eventRows, facts, footerLinks, footerText, heading, link, listingRow, listingTable, note, paragraph, sectionHeading } from './email-look'

const resend = new Resend(process.env.RESEND_API_KEY)
const sendEmail = createCheckedSend(options => resend.emails.send(options), reportEmailFailure)

/**
 * How a send that a job records turned out. `withheld` means the dev server
 * held the message back: nothing went, and nothing went wrong, so the job must
 * neither record it as sent nor count it as a failure.
 */
export type SendOutcome = { success: true } | { success: false, withheld: true } | { success: false, withheld?: false, error: unknown }

function sendOutcome(result: { id: string } | null): SendOutcome {
  return wasWithheld(result) ? { success: false, withheld: true } : { success: true }
}

const ARTIST_ALERT_HEADING = 'New shows from your favorite artists'
const ARTIST_ALERT_UNSUBSCRIBE_LINK = 'Turn off artist alerts'
const ARTIST_ALERT_ALL_EVENTS_LINK = 'See all events'
const ARTIST_ALERT_FOLLOWED_LINK = 'Artists you follow'
const ARTIST_ALERT_WHY = 'You\'re getting this because you follow these artists. You can turn off artist alerts and keep following them.'

function artistAlertMoreLine(moreCount: number): string {
  if (moreCount <= 0) return ''
  return `${moreCount} more new ${moreCount === 1 ? 'show' : 'shows'} will be in your next alert.`
}

// Default timezone for formatting dates in emails (fallback if venue/region timezone not available)
const DEFAULT_TIMEZONE = 'America/New_York'

// Helper to get timezone from a venue, with fallback to default
function getEventTimezone(venue: { region?: { timezone: string | null } | null } | null | undefined): string {
  return venue?.region?.timezone || DEFAULT_TIMEZONE
}

/** Saved events shown in one email. The rest are a link away, so it stays short. */
const SAVED_SHOWN = 6
/** The same for shows by artists the person follows. */
const ARTIST_SHOWS_SHOWN = 12
// Gmail cuts an email off at about 102 KB, unsubscribe link and all
const MAX_WEEKLY_BYTES = 100_000

/** The address a message is from, and the site's own address for its links. */
function mailSetup(): { from: string; baseUrl: string } {
  const config = useRuntimeConfig()
  return {
    from: config.emailFrom || '"AroundHere.live" <whatsup@aroundhere.live>',
    baseUrl: config.public.siteUrl || 'https://aroundhere.live',
  }
}

/**
 * Links to the site for one reader. Each names the area their account is in, so
 * the site opens there on a device where they are not signed in, rather than
 * guessing from their connection (useArea).
 */
interface SiteLinks {
  baseUrl: string
  home: string
  event: (slug: string) => string
  /** One of the site's lists, given as a path with a query of its own */
  list: (path: string) => string
}

function siteLinks(baseUrl: string, areaSlug?: string): SiteLinks {
  const area = areaSlug ? `?${new URLSearchParams({ area: areaSlug })}` : ''
  return {
    baseUrl,
    home: `${baseUrl}/${area}`,
    event: slug => `${baseUrl}/events/${slug}${area}`,
    list: path => `${baseUrl}${path}${area && (path.includes('?') ? area.replace('?', '&') : area)}`,
  }
}

/** A message with one thing to press: a heading, a line, a button and what to do if it was not you. */
function linkEmail(baseUrl: string, mail: { title: string; line: string; url: string; label: string; ifNotYou: string; lasts: string }): { html: string; text: string } {
  return {
    html: emailLayout({
      baseUrl,
      title: mail.title,
      content: heading(mail.title) + paragraph(mail.line) + button(mail.url, mail.label) + note(`${mail.lasts} ${mail.ifNotYou}`),
      footer: footerLinks([[`${baseUrl}/`, 'AroundHere.live']]),
    }),
    text: `${mail.title}\n\n${mail.line}\n\n${mail.url}\n\n${mail.lasts}\n\n${mail.ifNotYou}`,
  }
}

interface FavoriteEvent {
  id: string
  title: string
  slug: string
  startsAt: Date
  startTimeUnknown?: boolean
  imageUrl?: string | null
  // The time zone of the area the show is in
  timezone?: string
  venue: {
    name: string
    city?: string | null
  }
  matchedArtists: string[]
}

/** The link that confirms a new account's address. Rejects when it is not sent. */
export async function sendConfirmAddressEmail(email: string, url: string): Promise<void> {
  const { from, baseUrl } = mailSetup()

  // Log the link for local development
  if (process.dev) {
    console.log(`\n========== CONFIRM ADDRESS ==========\n${email}\n${url}\n`)
  }

  await sendEmail('confirm address', {
    from,
    to: email,
    subject: 'Confirm your email address',
    ...linkEmail(baseUrl, {
      title: 'Confirm your email address',
      line: 'Someone signed up for AroundHere.live with this address. If that was you, confirm it so the Wednesday email can reach you.',
      url,
      label: 'Confirm this address',
      ifNotYou: "If it wasn't you, ignore this email and don't open the link.",
      lasts: 'This link lasts 24 hours.',
    }),
  })
}

export async function sendMagicLinkEmail(email: string, magicLink: string) {
  const { from, baseUrl } = mailSetup()

  // Log magic link for local development
  if (process.dev) {
    console.log(`\n========== SIGN-IN LINK ==========\n${email}\n${magicLink}\n`)
  }

  try {
    await sendEmail('magic link', {
      from,
      to: email,
      subject: 'Sign in to AroundHere.live',
      ...linkEmail(baseUrl, {
        title: 'Sign in to AroundHere.live',
        line: 'Use this link to sign in.',
        url: magicLink,
        label: 'Sign in',
        ifNotYou: "If you didn't ask for this, you can ignore it.",
        lasts: 'This link works once and lasts 15 minutes.',
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send magic link email:', error)
    return { success: false, error }
  }
}

/** Send the link for setting a new password. */
export async function sendPasswordResetEmail(email: string, resetLink: string) {
  const { from, baseUrl } = mailSetup()

  // Log reset link for local development
  if (process.dev) {
    console.log(`\n========== PASSWORD RESET LINK ==========\n${email}\n${resetLink}\n`)
  }

  try {
    await sendEmail('password reset', {
      from,
      to: email,
      subject: 'Set a new password',
      ...linkEmail(baseUrl, {
        title: 'Set a new password',
        line: 'Use this link to set a new password for your AroundHere.live account.',
        url: resetLink,
        label: 'Set a new password',
        ifNotYou: "If you didn't ask for this, you can ignore it. Nothing changes unless you use the link.",
        lasts: 'This link lasts 1 hour.',
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send password reset email:', error)
    return { success: false, error }
  }
}

/** The link that moves an account to a new address, sent to that address. Rejects when it is not sent. */
export async function sendEmailChangeEmail(newEmail: string, url: string): Promise<void> {
  const { from, baseUrl } = mailSetup()
  await sendEmail('email change', {
    from,
    to: newEmail,
    subject: 'Confirm your new email address',
    ...linkEmail(baseUrl, {
      title: 'Confirm your new email address',
      line: 'Someone asked to use this address for their AroundHere.live account. If that was you, confirm it.',
      url,
      label: 'Confirm this address',
      ifNotYou: "If it wasn't you, ignore this email and don't open the link.",
      lasts: 'This link lasts 24 hours.',
    }),
  })
}

/**
 * Send an artist alert: shows by artists the person follows, newly listed in
 * the areas they follow. `moreCount` is how many further shows are waiting for the next
 * alert because this one was full.
 */
export async function sendFavoriteNotificationEmail(
  email: string,
  data: { userId: string; events: FavoriteEvent[]; moreCount: number; severalAreas?: boolean; areaSlug?: string },
): Promise<SendOutcome> {
  const { events, moreCount } = data

  try {
    const { from, baseUrl } = mailSetup()

    const site = siteLinks(baseUrl, data.areaSlug)

    // The link turns off artist alerts only, and works without signing in
    const unsubscribeToken = createUnsubscribeToken(data.userId, process.env.NUXT_SESSION_PASSWORD ?? '', 'artist-alerts')
    const unsubscribePageUrl = `${baseUrl}/unsubscribe?token=${unsubscribeToken}`
    // Where followed artists are managed
    const followedArtistsUrl = `${baseUrl}/account/likes#likes-artists`

    // Group events by the day it is where each one happens
    const eventsByDate = new Map<string, FavoriteEvent[]>()
    for (const event of events) {
      // Written as the weekly listings write a day: "Saturday, Jan 2"
      const dateKey = new Date(event.startsAt).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        timeZone: event.timezone || DEFAULT_TIMEZONE,
      })
      if (!eventsByDate.has(dateKey)) {
        eventsByDate.set(dateKey, [])
      }
      eventsByDate.get(dateKey)!.push(event)
    }

    // Generate HTML for events
    const eventsHtml = Array.from(eventsByDate.entries())
      .map(([date, dateEvents]) => dayHeading(escapeHtml(date)) + eventRows(dateEvents.map(event => eventRow({
        url: site.event(event.slug),
        title: event.title,
        imageUrl: event.imageUrl,
        when: eventTimeLabel(event, event.timezone || DEFAULT_TIMEZONE),
        where: [event.venue.name, event.venue.city].filter(Boolean).join(', '),
        note: artistAlertFollowLine(event.title, event.matchedArtists),
      }))))
      .join('')

    // Generate plain text version
    const eventsText = Array.from(eventsByDate.entries())
      .map(([date, dateEvents]) => {
        const eventItems = dateEvents
          .map((event) => {
            const time = eventTimeLabel(event, event.timezone || DEFAULT_TIMEZONE)
            const followLine = artistAlertFollowLine(event.title, event.matchedArtists)
            return `  - ${event.title}\n    ${time} @ ${event.venue.name}\n${followLine ? `    ${followLine}\n` : ''}    ${site.event(event.slug)}`
          })
          .join('\n\n')

        return `${date.toUpperCase()}\n${eventItems}`
      })
      .join('\n\n')

    const subjectCount = events.length === 1 ? '1 new show' : `${events.length} new shows`
    const intro = artistAlertIntro(events.length, new Set(events.flatMap(event => event.matchedArtists)).size, data.severalAreas)
    const moreLine = artistAlertMoreLine(moreCount)

    // Log for local development
    if (process.dev) {
      console.log('\n========== FAVORITE NOTIFICATION ==========')
      console.log(`Account: ${data.userId}`)
      console.log(`Events: ${events.length}`)
      console.log('============================================\n')
    }

    const result = await sendEmail('favorite notification', {
      from,
      to: email,
      subject: `${subjectCount} from your favorite artists`,
      html: emailLayout({
        baseUrl,
        homeUrl: site.home,
        title: ARTIST_ALERT_HEADING,
        content: heading(ARTIST_ALERT_HEADING)
          + paragraph(intro)
          + eventsHtml
          + (moreLine ? paragraph(moreLine) : '')
          + paragraph(link(site.home, ARTIST_ALERT_ALL_EVENTS_LINK)),
        footer: footerText(escapeHtml(ARTIST_ALERT_WHY))
          + footerLinks([[followedArtistsUrl, ARTIST_ALERT_FOLLOWED_LINK], [unsubscribePageUrl, ARTIST_ALERT_UNSUBSCRIBE_LINK]]),
      }),
      text: `
${ARTIST_ALERT_HEADING}

${intro}

${eventsText}
${moreLine ? `\n${moreLine}\n` : ''}
---
${ARTIST_ALERT_ALL_EVENTS_LINK}: ${site.home}

${ARTIST_ALERT_WHY}
${ARTIST_ALERT_FOLLOWED_LINK}: ${followedArtistsUrl}
${ARTIST_ALERT_UNSUBSCRIBE_LINK}: ${unsubscribePageUrl}
      `.trim(),
      headers: {
        'List-Unsubscribe': `<${baseUrl}/api/unsubscribe?token=${unsubscribeToken}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    })

    return sendOutcome(result)
  } catch (error) {
    console.error('Failed to send favorite notification email:', error)
    return { success: false, error }
  }
}

/**
 * Send admin email about a new event report
 */
export async function sendEventReportAdminEmail(
  adminEmail: string,
  params: { eventTitle: string; eventSlug: string; reason: string; message?: string | null }
) {
  const { from, baseUrl } = mailSetup()

  try {
    await sendEmail('event report (admin)', {
      from,
      to: adminEmail,
      subject: `Event Report: ${params.eventTitle}`,
      html: emailLayout({
        baseUrl,
        title: 'Problem reported with an event',
        content: heading('Problem reported with an event')
          + facts([['Event', params.eventTitle], ['Reason', params.reason], ...(params.message ? [['Message', params.message] as [string, string]] : [])])
          + button(`${baseUrl}/admin/reports`, 'Review reports'),
        footer: footerText('For moderators of AroundHere.live'),
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send event report admin email:', error)
    return { success: false, error }
  }
}

/**
 * Send admin email about a new event submission
 */
export async function sendEventSubmissionAdminEmail(
  adminEmail: string,
  params: { eventTitle: string; submitterEmail: string; date: string; location: string }
) {
  const { from, baseUrl } = mailSetup()

  try {
    await sendEmail('event submission (admin)', {
      from,
      to: adminEmail,
      subject: `New Event Submission: ${params.eventTitle}`,
      html: emailLayout({
        baseUrl,
        title: 'New event to review',
        content: heading('New event to review')
          + facts([['Title', params.eventTitle], ['Date', params.date], ['Location', params.location], ['Submitted by', params.submitterEmail]])
          + button(`${baseUrl}/admin/submissions`, 'Review submissions'),
        footer: footerText('For moderators of AroundHere.live'),
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send event submission admin email:', error)
    return { success: false, error }
  }
}

/**
 * Notify submitter about their event submission status change
 */
export async function sendSubmissionStatusEmail(
  submitterEmail: string,
  params: { eventTitle: string; eventSlug: string; status: 'APPROVED' | 'REJECTED' }
) {
  const { from, baseUrl } = mailSetup()

  const isApproved = params.status === 'APPROVED'
  const subject = isApproved
    ? `Your event "${params.eventTitle}" has been approved`
    : `Your event submission "${params.eventTitle}" was not approved`

  const title = isApproved ? 'Your event is listed' : "Your event wasn't approved"
  const name = `<strong>${escapeHtml(params.eventTitle)}</strong>`
  const content = isApproved
    ? paragraph(`${name} is now on AroundHere.live.`) + button(`${baseUrl}/events/${params.eventSlug}`, 'See your event')
    : paragraph(`${name} wasn't approved. Usually that means it was already listed or isn't the kind of event we list.`)
      + paragraph("If you think that's a mistake, you can submit it again.")

  try {
    await sendEmail('submission status', {
      from,
      to: submitterEmail,
      subject,
      html: emailLayout({
        baseUrl,
        title,
        content: heading(title) + content,
        footer: footerText("You're getting this because you submitted an event to AroundHere.live."),
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send submission status email:', error)
    return { success: false, error }
  }
}

/**
 * Types for recommendation email
 */
interface RecommendationEvent {
  event: {
    id: string
    title: string
    slug: string
    startsAt: Date
    startTimeUnknown?: boolean
    coverCharge: string | null
    summary: string | null
    eventType: string | null
    imageUrl: string | null
    locationName?: string | null
    locationCity?: string | null
    venue: {
      name: string
      city: string | null
      region?: { timezone: string | null } | null
    } | null
    artists: Array<{ name: string }>
  }
  matchedArtists?: string[]
  explanation?: string
}

interface WeekendListingEvent {
  time: string
  venue: string
  title: string
  slug: string
  kind?: string
  attendanceStatus?: 'INTERESTED' | 'GOING'
}

interface WeekendDayListings {
  date: Date
  dayLabel: string // "Friday Dec 27"
  events: WeekendListingEvent[]
}

interface UpcomingAttendanceEvent {
  id: string
  title: string
  slug: string
  startsAt: Date
  startTimeUnknown?: boolean
  imageUrl: string | null
  locationName?: string | null
  locationCity?: string | null
  venue: {
    name: string
    city: string | null
    region?: { timezone: string | null } | null
  } | null
  status: 'INTERESTED' | 'GOING'
}

interface RecommendationEmailData {
  favoriteArtistEvents: RecommendationEvent[]
  weekendPicks: RecommendationEvent[]
  comingUpPicks: RecommendationEvent[]
  upcomingAttendanceEvents?: UpcomingAttendanceEvent[]
  fullWeekendListings?: WeekendDayListings[]
  /** Kinds chosen under "What you like"; none means every kind is listed */
  chosenKinds: string[]
  /** The kinds left out of the listings, and the site's page for them */
  otherKinds: { text: string; path: string } | null
  userId: string
  isFirstEmail?: boolean
  // The account's own area, as written in a sentence. An account with none
  // is not sent this email; see sendAreaPromptEmail
  areaName: string
  /** Its slug, for the links to open the site there */
  areaSlug?: string
  /** The other areas it follows, which the picks and artists cover too */
  alsoCovers?: string[]
  /** Those of them with picks or something on this week, each with its own picks and the site's page for its week */
  otherAreas?: Array<{ name: string; path: string | null; picks?: RecommendationEvent[] }>
  hasTasteProfile: boolean
}

/**
 * Send weekly AI-curated recommendations email
 */
export async function sendRecommendationEmail(
  email: string,
  data: RecommendationEmailData
): Promise<SendOutcome> {
  const { from, baseUrl } = mailSetup()
  const site = siteLinks(baseUrl, data.areaSlug)

  const { favoriteArtistEvents, weekendPicks, comingUpPicks, upcomingAttendanceEvents, fullWeekendListings } = data
  const totalRecommendations = favoriteArtistEvents.length + weekendPicks.length + comingUpPicks.length + picksElsewhere(data).length
  const totalListingEvents = fullWeekendListings?.reduce((sum, day) => sum + day.events.length, 0) || 0
  const totalAttendance = upcomingAttendanceEvents?.length || 0

  const picks = (title: string, about: string, items: RecommendationEvent[], sayWhy: boolean, { more = 0, bigOnPhone = false } = {}) => items.length > 0
    ? sectionHeading(title) + note(about) + eventRows(items.map(item => pickRow(item, site, sayWhy, bigOnPhone)), bigOnPhone) + (more > 0 ? note(`And ${more} more.`) : '') + SECTION_GAP
    : ''
  const areaPicks = areasWithPicks(data)
  const blocks = weeklyEmailBlocks(data, totalListingEvents > 0, baseUrl)

  // Generate plain text version
  const unsubscribeToken = createUnsubscribeToken(data.userId, process.env.NUXT_SESSION_PASSWORD ?? '')
  const unsubscribePageUrl = `${baseUrl}/unsubscribe?token=${unsubscribeToken}`
  const plainText = generateRecommendationPlainText(data, site, unsubscribePageUrl)

  // Log for local development
  if (process.dev) {
    console.log('\n========== WEEKLY RECOMMENDATIONS ==========')
    console.log(`Email: ${email}`)
    console.log(`Favorites: ${favoriteArtistEvents.length}`)
    console.log(`Weekend Picks: ${weekendPicks.length}`)
    console.log(`Coming Up: ${comingUpPicks.length}`)
    console.log(`Upcoming Attendance: ${totalAttendance} events`)
    console.log(`Full Listings: ${totalListingEvents} events`)
    console.log('=============================================\n')
  }

  // Build subject line
  const subjectParts: string[] = []
  if (totalRecommendations > 0) {
    subjectParts.push(`${totalRecommendations} ${totalRecommendations === 1 ? 'pick' : 'picks'} for you`)
  }
  if (totalListingEvents > 0) {
    subjectParts.push(`${totalListingEvents} ${totalListingEvents === 1 ? 'event' : 'events'}`)
  }
  const subject = subjectParts.length > 0
    ? `This week: ${subjectParts.join(' + ')}`
    : 'Your week in events'

  // Build intro text
  const hasPersonalized = totalRecommendations > 0
  const hasAttendance = totalAttendance > 0
  const picked = `${totalRecommendations} ${totalRecommendations === 1 ? 'event' : 'events'} picked for you`
  let introText: string
  if (hasPersonalized && hasAttendance) {
    introText = `You have ${totalAttendance} upcoming ${totalAttendance === 1 ? 'event' : 'events'}, plus ${picked}${totalListingEvents > 0 ? " and the week's listings" : ''}.`
  } else if (hasAttendance) {
    introText = `You have ${totalAttendance} upcoming ${totalAttendance === 1 ? 'event' : 'events'}. Here's what else is happening this week.`
  } else if (!hasPersonalized && totalListingEvents === 0 && data.otherAreas?.length) {
    introText = OTHER_AREAS_INTRO
  } else if (hasPersonalized) {
    introText = `${totalRecommendations === 1 ? 'Here is' : 'Here are'} ${picked}${totalListingEvents > 0 ? ", plus the week's listings for your area" : ''}.`
  } else {
    introText = `Here's what's happening this week in your area.`
  }

  try {
    const result = await sendEmail('weekly recommendations', {
      from,
      to: email,
      subject,
      html: withinSize(totalListingEvents, listed => emailLayout({
        baseUrl,
        homeUrl: site.home,
        title: 'Your week',
        content: blocks.intro
          + heading('Your week')
          + paragraph(introText)
          + SECTION_GAP
          + renderSavedEvents(upcomingAttendanceEvents || [], site)
          + picks(SECTIONS.artists.title, data.alsoCovers?.length ? SECTIONS.artists.aboutSeveral : SECTIONS.artists.about, favoriteArtistEvents.slice(0, ARTIST_SHOWS_SHOWN), false, { more: favoriteArtistEvents.length - ARTIST_SHOWS_SHOWN })
          + picks(SECTIONS.weekend.title, SECTIONS.weekend.about, weekendPicks, true, { bigOnPhone: true })
          + picks(SECTIONS.later.title, SECTIONS.later.about, comingUpPicks, true)
          + areaPicks.map(area => sectionHeading(`Picks in ${escapeHtml(area.name)}`)
            + eventRows(area.picks.map(item => pickRow(item, site, true, false)))
            + (area.path ? note(link(site.list(area.path), `See the week in ${escapeHtml(area.name)}`)) : '')
            + SECTION_GAP).join('')
          + blocks.interestsNote
          + SECTION_GAP
          + renderWeekendListings(fullWeekendListings || [], site, data, listed)
          + renderOtherAreas(areasWithoutPicks(data), site.list)
          + button(site.home, 'See all events'),
        footer: weeklyFooter(baseUrl, unsubscribePageUrl),
      })),
      text: plainText,
      headers: {
        'List-Unsubscribe': `<${baseUrl}/api/unsubscribe?token=${unsubscribeToken}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    })

    return sendOutcome(result)
  } catch (error) {
    console.error('Failed to send recommendation email:', error)
    return { success: false, error }
  }
}

// The other areas an account follows, by whether there are picks to show for them
const areasWithPicks = (data: Pick<RecommendationEmailData, 'otherAreas'>) =>
  (data.otherAreas ?? []).flatMap(({ name, path, picks }) => picks?.length ? [{ name, path, picks }] : [])
const areasWithoutPicks = (data: Pick<RecommendationEmailData, 'otherAreas'>): OtherArea[] =>
  (data.otherAreas ?? []).flatMap(({ name, path, picks }) => path && !picks?.length ? [{ name, path }] : [])
const picksElsewhere = (data: Pick<RecommendationEmailData, 'otherAreas'>) => areasWithPicks(data).flatMap(area => area.picks)

// The opening line when only the other areas have anything on
const OTHER_AREAS_INTRO = "Here's what's on this week in the other areas you follow."

// Space between the parts of the weekly email
const SECTION_GAP = '<div style="height: 20px; line-height: 20px;">&nbsp;</div>'

/** The weekly email's sections, named the same in the HTML and the plain text. */
const SECTIONS = {
  saved: { title: 'Your saved events', about: "Events you're going to or interested in." },
  artists: { title: 'Artists you follow', about: 'Playing around your area soon.', aboutSeveral: 'Playing around your areas soon.' },
  weekend: { title: 'Picks for the weekend', about: 'Chosen from what you like.' },
  later: { title: 'Picks for later on', about: 'In the weeks ahead.' },
  listings: { title: "This week's events" },
}

/** The email with as many of the week's listings as fit, the last of the week left out first. */
function withinSize(listings: number, render: (listed: number) => string): string {
  const whole = render(listings)
  if (Buffer.byteLength(whole) <= MAX_WEEKLY_BYTES) return whole
  // Halve the gap between a count that fits and one that does not
  let fits = 0
  let tooMany = listings
  while (tooMany - fits > 1) {
    const middle = Math.floor((fits + tooMany) / 2)
    if (Buffer.byteLength(render(middle)) <= MAX_WEEKLY_BYTES) fits = middle
    else tooMany = middle
  }
  return render(fits)
}

function weeklyFooter(baseUrl: string, unsubscribePageUrl: string): string {
  return footerText('Details can change, so check with the venue before heading out.')
    + footerLinks([[`${baseUrl}/account/email`, 'Change your emails'], [unsubscribePageUrl, 'Unsubscribe']])
}

/** What an event's row says about when and where it is. */
function whenAndWhere(event: RecommendationEvent['event'] | UpcomingAttendanceEvent) {
  const timeZone = getEventTimezone(event.venue)
  const say = (options: Intl.DateTimeFormatOptions) => new Date(event.startsAt).toLocaleDateString('en-US', { ...options, timeZone })
  return {
    date: { weekday: say({ weekday: 'short' }), day: say({ month: 'short', day: 'numeric' }) },
    when: `${say({ weekday: 'short', month: 'short', day: 'numeric' })}, ${eventTimeLabel(event, timeZone)}`,
    where: [eventLocationName(event) ?? 'TBA', eventLocationCity(event)].filter(Boolean).join(', '),
  }
}

function pickRow({ event, explanation }: RecommendationEvent, site: SiteLinks, sayWhy: boolean, bigOnPhone: boolean): string {
  return eventRow({
    url: site.event(event.slug),
    title: event.title,
    imageUrl: event.imageUrl,
    ...whenAndWhere(event),
    note: sayWhy ? explanation : undefined,
    bigOnPhone,
  })
}

/** The line after the saved events shown, when there are more. */
function moreSaved(count: number): string {
  return count > SAVED_SHOWN ? `And ${count - SAVED_SHOWN} more.` : ''
}

/** The person's own saved events, soonest first, or nothing when there are none. */
function renderSavedEvents(events: UpcomingAttendanceEvent[], site: SiteLinks): string {
  if (events.length === 0) return ''
  const more = moreSaved(events.length)
  return sectionHeading(SECTIONS.saved.title)
    + note(SECTIONS.saved.about)
    + eventRows(events.slice(0, SAVED_SHOWN).map(event => eventRow({
      url: site.event(event.slug),
      title: event.title,
      imageUrl: event.imageUrl,
      ...whenAndWhere(event),
      status: event.status,
    })))
    + (more ? note(`${more} ${link(`${site.baseUrl}/account/saved`, 'See all your saved events')}`) : '')
    + SECTION_GAP
}

/**
 * Render condensed weekend listings (all events grouped by day)
 * Column order: Time, Title, Venue
 */
function renderWeekendListings(
  listings: WeekendDayListings[],
  site: SiteLinks,
  kinds: Pick<RecommendationEmailData, 'chosenKinds' | 'otherKinds'>,
  most: number,
): string {
  const { baseUrl } = site
  const others = kinds.otherKinds
    ? note(`${escapeHtml(kinds.otherKinds.text)} ${link(site.list(kinds.otherKinds.path), 'See them')}`)
    : ''
  if (listings.length === 0) return others
  const about = listingsNote(kinds.chosenKinds)
  let room = most
  const shown = listings.map((day) => {
    const events = day.events.slice(0, room)
    room -= events.length
    return { ...day, events }
  }).filter(day => day.events.length > 0)
  const left = listings.reduce((sum, day) => sum + day.events.length, 0) - (most - room)

  return sectionHeading(SECTIONS.listings.title)
    + note(`${about.about} ${about.ask} ${link(`${baseUrl}/account/likes`, about.link)}`)
    + shown.map(day => dayHeading(escapeHtml(day.dayLabel)) + listingTable(day.events.map(event => listingRow({
      url: site.event(event.slug),
      time: event.time,
      title: event.title,
      venue: event.venue,
      kind: event.kind,
      status: event.attendanceStatus,
    })))).join('')
    + (left > 0 ? note(`And ${left} more this week. ${link(site.home, 'See all events')}`) : '')
    + others
}

/**
 * Generate plain text version of recommendation email
 */
function generateRecommendationPlainText(
  data: RecommendationEmailData,
  site: SiteLinks,
  unsubscribeUrl: string
): string {
  const { baseUrl } = site
  const { favoriteArtistEvents, weekendPicks, comingUpPicks, upcomingAttendanceEvents, fullWeekendListings } = data
  const sections: string[] = []

  // User's upcoming attendance events (first section)
  const attendanceText = attendancePlainText(upcomingAttendanceEvents, site)
  if (attendanceText) sections.push(attendanceText)

  if (favoriteArtistEvents.length > 0) {
    const events = favoriteArtistEvents
      .map((item) => {
        const date = new Date(item.event.startsAt).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'America/New_York',
        })
        const venue = eventLocationName(item.event) ?? 'TBA'
        const detail = item.event.summary || ''
        return `  - ${item.event.title}\n    ${date} @ ${venue}${detail ? `\n    ${detail}` : ''}\n    ${site.event(item.event.slug)}`
      })
      .join('\n\n')
    sections.push(`${SECTIONS.artists.title.toUpperCase()}\n${events}`)
  }

  if (weekendPicks.length > 0) sections.push(`${SECTIONS.weekend.title.toUpperCase()}\n${picksPlainText(weekendPicks, site)}`)
  if (comingUpPicks.length > 0) sections.push(`${SECTIONS.later.title.toUpperCase()}\n${picksPlainText(comingUpPicks, site)}`)
  for (const area of areasWithPicks(data)) {
    const week = area.path ? `\n\n  See the week in ${area.name}: ${site.list(area.path)}` : ''
    sections.push(`${`Picks in ${area.name}`.toUpperCase()}\n${picksPlainText(area.picks, site)}${week}`)
  }

  sections.push(interestsNoteText(data.hasTasteProfile, baseUrl))
  sections.push(areaNoteText(data.areaName, baseUrl, data.alsoCovers))

  const hasListings = !!fullWeekendListings && fullWeekendListings.length > 0

  // Full weekend listings with attendance indicators (Time, Title, Venue order)
  if (fullWeekendListings && fullWeekendListings.length > 0) {
    const daysText = fullWeekendListings.map(day => {
      const eventsText = day.events
        .map(event => {
          const statusPrefix = event.attendanceStatus === 'GOING' ? '✓ ' : event.attendanceStatus === 'INTERESTED' ? '★ ' : ''
          return `  ${event.time} - ${statusPrefix}${event.title}${event.kind ? ` (${event.kind})` : ''} @ ${event.venue}`
        })
        .join('\n')
      return `${day.dayLabel.toUpperCase()}\n${eventsText}`
    }).join('\n\n')
    const note = listingsNote(data.chosenKinds)
    sections.push(`${SECTIONS.listings.title.toUpperCase()}\n${[note.about, note.ask, `${note.link}: ${baseUrl}/account/likes`].filter(Boolean).join(' ')}\n\n${daysText}`)
  }
  if (data.otherKinds) sections.push(`${data.otherKinds.text} See them: ${site.list(data.otherKinds.path)}`)
  const linkedOnly = areasWithoutPicks(data)
  if (linkedOnly.length > 0) sections.push(otherAreasText(linkedOnly, site.list))

  const hasPersonalized = favoriteArtistEvents.length > 0 || weekendPicks.length > 0 || comingUpPicks.length > 0 || picksElsewhere(data).length > 0
  const intro = !hasPersonalized && !hasListings && data.otherAreas?.length
    ? OTHER_AREAS_INTRO
    : hasPersonalized
    ? `Here are events picked for you${hasListings ? ", plus the week's listings for your area" : ''}.`
    : 'Here\'s what\'s happening this week in your area.'

  const welcome = data.isFirstEmail
    ? `${firstEmailIntro(hasListings ? data.areaName : null)}\n\n`
    : ''

  return `
${welcome}Your week

${intro}

${sections.join('\n\n---\n\n')}

---
Details can change, so check with the venue before heading out.

See all events: ${site.home}
Change your emails: ${baseUrl}/account/email
Unsubscribe: ${unsubscribeUrl}
  `.trim()
}

/** A list of picks as plain text, each with why it might suit. */
function picksPlainText(picks: RecommendationEvent[], site: SiteLinks): string {
  return picks.map((item) => {
    const date = new Date(item.event.startsAt).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: getEventTimezone(item.event.venue),
    })
    const detail = pickDetailLine(item.explanation, item.event.summary)
    return `  - ${item.event.title}\n    ${date} @ ${eventLocationName(item.event) ?? 'TBA'}${detail ? `\n    ${detail}` : ''}\n    ${site.event(item.event.slug)}`
  }).join('\n\n')
}

/** The person's own saved events as plain text, or nothing when there are none. */
function attendancePlainText(events: UpcomingAttendanceEvent[] | undefined, site: SiteLinks): string {
  if (!events || events.length === 0) return ''
  const more = moreSaved(events.length)
  const lines = events
    .slice(0, SAVED_SHOWN)
    .map((event) => {
      const date = new Date(event.startsAt).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'America/New_York',
      })
      const time = eventTimeLabel(event)
      const venue = eventLocationName(event) ?? 'TBA'
      const statusIcon = event.status === 'GOING' ? '[Going]' : '[Interested]'
      return `  ${statusIcon} ${event.title}\n    ${date} @ ${time} - ${venue}\n    ${site.event(event.slug)}`
    })
    .join('\n\n')
  return `${SECTIONS.saved.title.toUpperCase()}\n${lines}${more ? `\n\n  ${more} See all your saved events: ${site.baseUrl}/account/saved` : ''}`
}

/**
 * The one email an account with no area gets from the weekly run: a request
 * to choose an area, with the person's own saved events if there are any. It
 * carries no listings or picks, since there is no area to take them from.
 */
export async function sendAreaPromptEmail(
  email: string,
  data: { userId: string; upcomingAttendanceEvents?: UpcomingAttendanceEvent[] },
): Promise<SendOutcome> {
  const { from, baseUrl } = mailSetup()
  const chooseUrl = areaPromptUrl(baseUrl)

  const unsubscribeToken = createUnsubscribeToken(data.userId, process.env.NUXT_SESSION_PASSWORD ?? '')
  const unsubscribePageUrl = `${baseUrl}/unsubscribe?token=${unsubscribeToken}`
  const attendanceText = attendancePlainText(data.upcomingAttendanceEvents, siteLinks(baseUrl))

  const text = `
${AREA_PROMPT_LINE}

${AREA_PROMPT_LINK}: ${chooseUrl}
${attendanceText ? `\n---\n\n${attendanceText}\n` : ''}
---
Details can change, so check with the venue before heading out.

Change your emails: ${baseUrl}/account/email
Unsubscribe: ${unsubscribePageUrl}
  `.trim()

  try {
    const result = await sendEmail('choose your area', {
      from,
      to: email,
      subject: AREA_PROMPT_SUBJECT,
      html: emailLayout({
        baseUrl,
        title: AREA_PROMPT_LINK,
        content: heading(AREA_PROMPT_LINK)
          + paragraph(AREA_PROMPT_LINE)
          + button(chooseUrl, AREA_PROMPT_LINK)
          + renderSavedEvents(data.upcomingAttendanceEvents || [], siteLinks(baseUrl)),
        footer: weeklyFooter(baseUrl, unsubscribePageUrl),
      }),
      text,
      headers: {
        'List-Unsubscribe': `<${baseUrl}/api/unsubscribe?token=${unsubscribeToken}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    })
    return sendOutcome(result)
  } catch (error) {
    console.error('Failed to send choose-your-area email:', error)
    return { success: false, error }
  }
}

/**
 * Notify venue moderator(s) about a new community event submission at their venue
 */
export async function sendVenueModeratorSubmissionEmail(
  moderatorEmail: string,
  params: {
    eventTitle: string
    submitterEmail: string
    date: string
    venueName: string
    venueSlug: string
  }
) {
  const { from, baseUrl } = mailSetup()

  try {
    await sendEmail('venue moderator submission', {
      from,
      to: moderatorEmail,
      subject: `New event submitted at ${params.venueName}: ${params.eventTitle}`,
      html: emailLayout({
        baseUrl,
        title: 'New event at your venue',
        content: heading('New event at your venue')
          + paragraph(`Someone submitted an event at ${escapeHtml(params.venueName)}.`)
          + facts([['Event', params.eventTitle], ['Date', params.date], ['Submitted by', params.submitterEmail]])
          + button(`${baseUrl}/venues/${encodeURIComponent(params.venueSlug)}/moderate`, 'Review it'),
        footer: footerText(`You're getting this because you're a moderator for ${escapeHtml(params.venueName)} on AroundHere.live.`),
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send venue moderator submission email:', error)
    return { success: false, error }
  }
}
