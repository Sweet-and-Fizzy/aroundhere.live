import { eventTimeLabel } from './event-times'
import { Resend } from 'resend'
import { createCheckedSend, wasWithheld } from './email-send'
import { reportEmailFailure } from '../services/alerting'
import { eventLocationName, eventLocationCity } from '../../shared/utils/eventLocation'
import { AREA_PROMPT_LINE, AREA_PROMPT_LINK, AREA_PROMPT_SUBJECT, LINK_STYLE, areaNoteText, areaPromptUrl, firstEmailIntro, interestsNoteText, listingsNote, pickDetailLine, weeklyEmailBlocks } from './email-weekly-blocks'
import { createUnsubscribeToken } from './unsubscribe-token'
import { artistAlertFollowLine, artistAlertIntro } from './email-artist-alert-blocks'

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

const ARTIST_ALERT_UNSUBSCRIBE_LINK = 'Turn off artist alerts'
const ARTIST_ALERT_ALL_EVENTS_LINK = 'See all events'
const ARTIST_ALERT_FOLLOWED_LINK = 'Artists you follow'
const ARTIST_ALERT_WHY = 'You\'re getting this because you follow these artists. You can turn off artist alerts and keep following them.'

// The heading over each day's shows, in the weekly listings and artist alerts
const DAY_HEADING_STYLE = 'font-weight: 600; color: #374151; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px; border-bottom: 2px solid #e5e7eb; padding-bottom: 6px;'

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

/**
 * Shared email layout wrapper
 * Provides consistent header, content area, and footer across all emails
 */
function emailLayout(options: {
  logoUrl: string
  content: string
  footerContent: string
}): string {
  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          .listing-table small {
            font-size: 12px;
          }
          /* Prevent auto-linking of dates/times */
          a[x-apple-data-detectors] {
            color: inherit !important;
            text-decoration: none !important;
            font-size: inherit !important;
            font-family: inherit !important;
            font-weight: inherit !important;
            line-height: inherit !important;
          }
          .no-link, .no-link * {
            color: #6b7280 !important;
            text-decoration: none !important;
            pointer-events: none !important;
          }
          u + #body a {
            color: inherit;
            text-decoration: none;
            font-size: inherit;
            font-family: inherit;
            font-weight: inherit;
            line-height: inherit;
          }
          @media only screen and (max-width: 480px) {
            .email-body {
              padding: 24px 16px !important;
            }
            .email-header {
              padding: 24px 16px !important;
            }
            .email-footer {
              padding: 16px !important;
            }
            .card-grid td {
              display: block !important;
              width: 100% !important;
              padding: 8px 0 !important;
            }
            .card-grid tr {
              display: block !important;
            }
            .listing-table {
              display: block !important;
            }
            .listing-table tr {
              display: block !important;
              padding: 10px 0 !important;
              border-bottom: 1px solid #e5e7eb !important;
            }
            .listing-table td {
              display: inline !important;
              width: auto !important;
              padding: 0 !important;
            }
            .listing-table td.listing-time {
              display: block !important;
              font-size: 11px !important;
              font-weight: 600 !important;
              color: #6b7280 !important;
              text-transform: uppercase !important;
              letter-spacing: 0.5px !important;
              margin-bottom: 2px !important;
            }
            .listing-table td.listing-title {
              display: block !important;
              font-size: 15px !important;
              font-weight: 500 !important;
              color: #111827 !important;
              margin-bottom: 2px !important;
            }
            .listing-table small {
              color: #6b7280 !important;
            }
            .listing-table td.listing-venue {
              display: block !important;
              font-size: 13px !important;
              color: #6b7280 !important;
            }
          }
        </style>
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 0; background-color: #f3f4f6;">
        <div class="email-header" style="background-color: #111827; padding: 32px 30px; text-align: center;">
          <!--[if mso]>
          <table role="presentation" align="center"><tr><td>
          <![endif]-->
          <img src="${options.logoUrl}" alt="AroundHere.live" style="height: 28px; width: auto; display: inline-block;" />
          <!--[if mso]>
          </td></tr></table>
          <![endif]-->
          <div style="display: none; max-height: 0; overflow: hidden; color: #ffffff; font-size: 20px; font-weight: 700; letter-spacing: -0.5px;">
            AroundHere.live
          </div>
        </div>

        <div class="email-body" style="background-color: #ffffff; padding: 40px 30px;">
          ${options.content}
        </div>

        <div class="email-footer" style="background-color: #f3f4f6; padding: 20px 30px; text-align: center;">
          ${options.footerContent}
        </div>
      </body>
    </html>
  `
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
export async function sendConfirmAddressEmail(email: string, link: string): Promise<void> {
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'

  // Log the link for local development
  if (process.dev) {
    console.log(`\n========== CONFIRM ADDRESS ==========\n${email}\n${link}\n`)
  }

  await sendEmail('confirm address', {
    from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
    to: email,
    subject: 'Confirm your email address',
    html: emailLayout({
      logoUrl: `${baseUrl}/around-here-logo-email.png`,
      content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">Confirm your email address</h2>

          <p style="color: #4b5563; font-size: 15px; margin-bottom: 28px;">
            Someone signed up for AroundHere.live with this address. If that was you, confirm it so the Wednesday email can reach you.
          </p>

          <div style="text-align: center; margin: 32px 0;">
            <a href="${link}"
               style="background-color: #111827;
                      color: #ffffff;
                      text-decoration: none;
                      padding: 14px 32px;
                      border-radius: 8px;
                      font-weight: 600;
                      font-size: 15px;
                      display: inline-block;">
              Confirm this address
            </a>
          </div>

          <p style="color: #6b7280; font-size: 13px; margin-top: 32px;">
            If it wasn't you, ignore this email and don't press the button.
          </p>
        `,
      footerContent: `
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            This link lasts 24 hours.
          </p>
        `,
    }),
    text: `
Confirm your email address

Someone signed up for AroundHere.live with this address. If that was you, confirm it so the Wednesday email can reach you:

${link}

This link lasts 24 hours.

If it wasn't you, ignore this email and don't open the link.
      `.trim(),
  })
}

export async function sendMagicLinkEmail(email: string, magicLink: string) {
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  // Log magic link for local development
  if (process.dev) {
    console.log('\n========== MAGIC LINK ==========')
    console.log(`Email: ${email}`)
    console.log(`Link: ${magicLink}`)
    console.log('=================================\n')
  }

  try {
    await sendEmail('magic link', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: email,
      subject: 'Sign in to AroundHere.live',
      html: emailLayout({
        logoUrl,
        content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">Sign in to your account</h2>

          <p style="color: #4b5563; font-size: 15px; margin-bottom: 28px;">
            Click the button below to sign in. This link will expire in 15 minutes.
          </p>

          <div style="text-align: center; margin: 32px 0;">
            <a href="${magicLink}"
               style="background-color: #111827;
                      color: #ffffff;
                      text-decoration: none;
                      padding: 14px 32px;
                      border-radius: 8px;
                      font-weight: 600;
                      font-size: 15px;
                      display: inline-block;">
              Sign In
            </a>
          </div>

          <p style="color: #6b7280; font-size: 13px; margin-top: 32px;">
            If you didn't request this email, you can safely ignore it.
          </p>
        `,
        footerContent: `
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            This link expires in 15 minutes for security.
          </p>
        `,
      }),
      text: `
Sign in to AroundHere.live

Click the link below to sign in to your account:

${magicLink}

This link will expire in 15 minutes.

If you didn't request this email, you can safely ignore it.
      `.trim(),
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to send magic link email:', error)
    return { success: false, error }
  }
}

/**
 * Send password reset email
 */
export async function sendPasswordResetEmail(email: string, resetLink: string) {
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  // Log reset link for local development
  if (process.dev) {
    console.log('\n========== PASSWORD RESET LINK ==========')
    console.log(`Email: ${email}`)
    console.log(`Link: ${resetLink}`)
    console.log('==========================================\n')
  }

  try {
    await sendEmail('password reset', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: email,
      subject: 'Reset your password',
      html: emailLayout({
        logoUrl,
        content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">Reset your password</h2>

          <p style="color: #4b5563; font-size: 15px; margin-bottom: 28px;">
            Click the button below to reset your password. This link will expire in 1 hour.
          </p>

          <div style="text-align: center; margin: 32px 0;">
            <a href="${resetLink}"
               style="background-color: #111827;
                      color: #ffffff;
                      text-decoration: none;
                      padding: 14px 32px;
                      border-radius: 8px;
                      font-weight: 600;
                      font-size: 15px;
                      display: inline-block;">
              Reset Password
            </a>
          </div>

          <p style="color: #6b7280; font-size: 13px; margin-top: 32px;">
            If you didn't request a password reset, you can safely ignore this email.
          </p>
        `,
        footerContent: `
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            This link expires in 1 hour for security.
          </p>
        `,
      }),
      text: `
Reset your password

Click the link below to reset your password:

${resetLink}

This link will expire in 1 hour.

If you didn't request a password reset, you can safely ignore this email.
      `.trim(),
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to send password reset email:', error)
    return { success: false, error }
  }
}

/**
 * Send an artist alert: shows by artists the person follows, newly listed in
 * their area. `moreCount` is how many further shows are waiting for the next
 * alert because this one was full.
 */
export async function sendFavoriteNotificationEmail(
  email: string,
  data: { userId: string; events: FavoriteEvent[]; moreCount: number },
): Promise<SendOutcome> {
  const { events, moreCount } = data

  try {
    const config = useRuntimeConfig()
    const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
    const logoUrl = `${baseUrl}/around-here-logo-email.png`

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
      .map(([date, dateEvents]) => {
        const eventItems = dateEvents
          .map((event) => {
            const followLine = artistAlertFollowLine(event.title, event.matchedArtists)

            const time = eventTimeLabel(event, event.timezone || DEFAULT_TIMEZONE)

            // Only an image a mail client can load: a full web address
            const imageUrl = event.imageUrl && /^https?:\/\//i.test(event.imageUrl) ? event.imageUrl : null
            const imageHtml = imageUrl
              ? `<td style="padding: 12px 12px 12px 0; border-bottom: 1px solid #e5e7eb; vertical-align: top; width: 80px;">
                  <a href="${baseUrl}/events/${event.slug}">
                    <img src="${escapeHtml(imageUrl)}" alt="" style="width: 80px; height: 80px; object-fit: cover; border-radius: 6px; display: block;" />
                  </a>
                </td>`
              : ''

            return `
              <tr>
                ${imageHtml}
                <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb; vertical-align: top;">
                  <a href="${baseUrl}/events/${event.slug}" style="color: #111827; text-decoration: none; font-weight: 500; font-size: 15px;">
                    ${escapeHtml(event.title)}
                  </a>
                  <div style="color: #6b7280; font-size: 13px; margin-top: 4px;">
                    ${time} @ ${escapeHtml(event.venue.name)}${event.venue.city ? `, ${escapeHtml(event.venue.city)}` : ''}
                  </div>
                  ${followLine ? `<div style="color: #9ca3af; font-size: 12px; margin-top: 2px;">${escapeHtml(followLine)}</div>` : ''}
                </td>
              </tr>
            `
          })
          .join('')

        return `
          <div style="margin-bottom: 24px;">
            <div style="${DAY_HEADING_STYLE}">
              ${date}
            </div>
            <table style="width: 100%; border-collapse: collapse;">
              ${eventItems}
            </table>
          </div>
        `
      })
      .join('')

    // Generate plain text version
    const eventsText = Array.from(eventsByDate.entries())
      .map(([date, dateEvents]) => {
        const eventItems = dateEvents
          .map((event) => {
            const time = eventTimeLabel(event, event.timezone || DEFAULT_TIMEZONE)
            const followLine = artistAlertFollowLine(event.title, event.matchedArtists)
            return `  - ${event.title}\n    ${time} @ ${event.venue.name}\n${followLine ? `    ${followLine}\n` : ''}    ${baseUrl}/events/${event.slug}`
          })
          .join('\n\n')

        return `${date.toUpperCase()}\n${eventItems}`
      })
      .join('\n\n')

    const subjectCount = events.length === 1 ? '1 new show' : `${events.length} new shows`
    const intro = artistAlertIntro(events.length, new Set(events.flatMap(event => event.matchedArtists)).size)
    const moreLine = artistAlertMoreLine(moreCount)

    // Log for local development
    if (process.dev) {
      console.log('\n========== FAVORITE NOTIFICATION ==========')
      console.log(`Account: ${data.userId}`)
      console.log(`Events: ${events.length}`)
      console.log('============================================\n')
    }

    const result = await sendEmail('favorite notification', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: email,
      subject: `${subjectCount} from your favorite artists`,
      html: emailLayout({
        logoUrl,
        content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">
            New shows from your favorite artists
          </h2>

          <p style="color: #4b5563; font-size: 15px; margin-bottom: 28px;">
            ${intro}
          </p>

          ${eventsHtml}

          ${moreLine ? `<p style="color: #4b5563; font-size: 14px; margin: 0 0 16px 0;">${moreLine}</p>` : ''}

          <p style="color: #4b5563; font-size: 14px; margin: 24px 0 0 0;">
            <a href="${baseUrl}/" style="${LINK_STYLE}">${ARTIST_ALERT_ALL_EVENTS_LINK}</a>
          </p>
        `,
        footerContent: `
          <p style="color: #6b7280; font-size: 12px; margin: 0 0 12px 0;">
            ${escapeHtml(ARTIST_ALERT_WHY)}
          </p>
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            <a href="${followedArtistsUrl}" style="color: #6b7280; text-decoration: underline;">${ARTIST_ALERT_FOLLOWED_LINK}</a>
            &nbsp;•&nbsp;
            <a href="${unsubscribePageUrl}" style="color: #6b7280; text-decoration: underline;">${ARTIST_ALERT_UNSUBSCRIBE_LINK}</a>
          </p>
        `,
      }),
      text: `
New shows from your favorite artists

${intro}

${eventsText}
${moreLine ? `\n${moreLine}\n` : ''}
---
${ARTIST_ALERT_ALL_EVENTS_LINK}: ${baseUrl}/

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
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  try {
    await sendEmail('event report (admin)', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: adminEmail,
      subject: `Event Report: ${params.eventTitle}`,
      html: emailLayout({
        logoUrl,
        content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">Event Report</h2>
          <p style="color: #4b5563; font-size: 15px;"><strong>Event:</strong> ${escapeHtml(params.eventTitle)}</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>
          ${params.message ? `<p style="color: #4b5563; font-size: 15px;"><strong>Message:</strong> ${escapeHtml(params.message)}</p>` : ''}
          <div style="text-align: center; margin: 32px 0;">
            <a href="${baseUrl}/admin/reports" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">Review Reports</a>
          </div>
        `,
        footerContent: '<p style="color: #9ca3af; font-size: 12px; margin: 0;">Admin notification from AroundHere.live</p>',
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
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  try {
    await sendEmail('event submission (admin)', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: adminEmail,
      subject: `New Event Submission: ${params.eventTitle}`,
      html: emailLayout({
        logoUrl,
        content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">New Event Submission</h2>
          <p style="color: #4b5563; font-size: 15px;"><strong>Title:</strong> ${escapeHtml(params.eventTitle)}</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Date:</strong> ${escapeHtml(params.date)}</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Location:</strong> ${escapeHtml(params.location)}</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Submitted by:</strong> ${escapeHtml(params.submitterEmail)}</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${baseUrl}/admin/submissions" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">Review Submissions</a>
          </div>
        `,
        footerContent: '<p style="color: #9ca3af; font-size: 12px; margin: 0;">Admin notification from AroundHere.live</p>',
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
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  const isApproved = params.status === 'APPROVED'
  const subject = isApproved
    ? `Your event "${params.eventTitle}" has been approved`
    : `Your event submission "${params.eventTitle}" was not approved`

  const content = isApproved
    ? `
      <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">Event Approved</h2>
      <p style="color: #4b5563; font-size: 15px;">Your event <strong>${escapeHtml(params.eventTitle)}</strong> is now listed on AroundHere.live.</p>
      <div style="text-align: center; margin: 32px 0;">
        <a href="${baseUrl}/events/${params.eventSlug}" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">View Event</a>
      </div>
    `
    : `
      <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">Submission Not Approved</h2>
      <p style="color: #4b5563; font-size: 15px;">Your event <strong>${escapeHtml(params.eventTitle)}</strong> wasn't approved. Usually that means it was already listed or isn't the kind of event we list.</p>
      <p style="color: #4b5563; font-size: 15px;">If you think that's a mistake, you can submit it again.</p>
    `

  try {
    await sendEmail('submission status', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: submitterEmail,
      subject,
      html: emailLayout({
        logoUrl,
        content,
        footerContent: `
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            <a href="${baseUrl}/account/email" style="color: #6b7280; text-decoration: underline;">Manage preferences</a>
          </p>
        `,
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send submission status email:', error)
    return { success: false, error }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

// Zero-width space character to break up date/time patterns
const ZWSP = '\u200B'

/**
 * Break up date patterns with zero-width spaces to prevent auto-linking
 * Email clients detect patterns like "Fri, Dec 27" and auto-link them
 */
function breakUpDatePattern(text: string): string {
  // Insert zero-width space after commas and before numbers
  return escapeHtml(text)
    .replace(/,/g, `,${ZWSP}`)
    .replace(/(\d+)/g, `${ZWSP}$1`)
}

/**
 * Break up time patterns with zero-width spaces to prevent auto-linking
 * Email clients detect patterns like "6:00 PM" and auto-link them
 */
function breakUpTimePattern(text: string): string {
  // Insert zero-width space before colon and before AM/PM
  return escapeHtml(text)
    .replace(/:/, `${ZWSP}:`)
    .replace(/(AM|PM)/i, `${ZWSP}$1`)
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
  hasTasteProfile: boolean
}

/**
 * Send weekly AI-curated recommendations email
 */
export async function sendRecommendationEmail(
  email: string,
  data: RecommendationEmailData
): Promise<SendOutcome> {
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  const { favoriteArtistEvents, weekendPicks, comingUpPicks, upcomingAttendanceEvents, fullWeekendListings } = data
  const totalRecommendations = favoriteArtistEvents.length + weekendPicks.length + comingUpPicks.length
  const totalListingEvents = fullWeekendListings?.reduce((sum, day) => sum + day.events.length, 0) || 0
  const totalAttendance = upcomingAttendanceEvents?.length || 0

  // Generate HTML for favorite artist section
  const favoriteArtistsHtml = favoriteArtistEvents.length > 0
    ? `
      <div style="margin-bottom: 32px;">
        <h3 style="color: #111827; font-size: 16px; font-weight: 600; margin: 0 0 8px 0; display: flex; align-items: center;">
          <span style="display: inline-block; width: 24px; height: 24px; background-color: #dc2626; border-radius: 50%; margin-right: 10px; text-align: center; line-height: 24px; color: white; font-size: 12px; flex-shrink: 0;">&#9829;</span>
          Your Favorite Artists This Week
        </h3>
        <p style="color: #6b7280; font-size: 14px; margin: 0 0 16px 0;">Artists you've favorited are playing soon.</p>
        ${renderEventGrid(favoriteArtistEvents, baseUrl, true)}
      </div>
    `
    : ''

  // Generate HTML for weekend picks section
  const weekendPicksHtml = weekendPicks.length > 0
    ? `
      <div style="margin-bottom: 32px;">
        <h3 style="color: #111827; font-size: 16px; font-weight: 600; margin: 0 0 8px 0; display: flex; align-items: center;">
          <span style="display: inline-block; width: 24px; height: 24px; background-color: #7c3aed; border-radius: 50%; margin-right: 10px; text-align: center; line-height: 24px; color: white; font-size: 12px; flex-shrink: 0;">&#9733;</span>
          Weekend Picks
        </h3>
        <p style="color: #6b7280; font-size: 14px; margin: 0 0 16px 0;">Events we think you'll enjoy based on what you like.</p>
        ${renderEventGrid(weekendPicks, baseUrl, false)}
      </div>
    `
    : ''

  // Generate HTML for coming up section
  const comingUpHtml = comingUpPicks.length > 0
    ? `
      <div style="margin-bottom: 32px;">
        <h3 style="color: #111827; font-size: 16px; font-weight: 600; margin: 0 0 8px 0; display: flex; align-items: center;">
          <span style="display: inline-block; width: 24px; height: 24px; background-color: #0891b2; border-radius: 50%; margin-right: 10px; text-align: center; line-height: 24px; color: white; font-size: 12px; flex-shrink: 0;">&#10148;</span>
          Coming Up
        </h3>
        <p style="color: #6b7280; font-size: 14px; margin: 0 0 16px 0;">More recommendations for the weeks ahead.</p>
        ${renderEventGrid(comingUpPicks, baseUrl, false)}
      </div>
    `
    : ''

  // Generate HTML for user's upcoming attendance (events they're interested in or going to)
  const upcomingAttendanceHtml = renderUpcomingAttendance(upcomingAttendanceEvents || [], baseUrl)

  // Generate HTML for full weekend listings
  const fullListingsHtml = renderWeekendListings(fullWeekendListings || [], baseUrl, data)
  const blocks = weeklyEmailBlocks(data, totalListingEvents > 0, baseUrl)

  // Generate plain text version
  const unsubscribeToken = createUnsubscribeToken(data.userId, process.env.NUXT_SESSION_PASSWORD ?? '')
  const unsubscribePageUrl = `${baseUrl}/unsubscribe?token=${unsubscribeToken}`
  const plainText = generateRecommendationPlainText(data, baseUrl, unsubscribePageUrl)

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
    subjectParts.push(`${totalRecommendations} picks for you`)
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
  let introText: string
  if (hasPersonalized && hasAttendance) {
    introText = `You have ${totalAttendance} upcoming ${totalAttendance === 1 ? 'event' : 'events'}, plus ${totalRecommendations} ${totalRecommendations === 1 ? 'event' : 'events'} picked for you and the week's listings.`
  } else if (hasAttendance) {
    introText = `You have ${totalAttendance} upcoming ${totalAttendance === 1 ? 'event' : 'events'}. Here's what else is happening this week.`
  } else if (hasPersonalized) {
    introText = `Here are ${totalRecommendations} ${totalRecommendations === 1 ? 'event' : 'events'} picked for you, plus the week's listings for your area.`
  } else {
    introText = `Here's what's happening this week in your area.`
  }

  try {
    const result = await sendEmail('weekly recommendations', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: email,
      subject,
      html: emailLayout({
        logoUrl,
        content: `
          ${blocks.intro}

          <h2 style="color: #111827; margin-top: 0; font-size: 22px; font-weight: 600;">
            Your week
          </h2>

          <p style="color: #4b5563; font-size: 15px; margin-bottom: 28px;">
            ${introText}
          </p>

          ${upcomingAttendanceHtml}
          ${favoriteArtistsHtml}
          ${weekendPicksHtml}
          ${comingUpHtml}
          ${blocks.interestsNote}
          ${fullListingsHtml}

          <div style="text-align: center; margin: 32px 0;">
            <a href="${baseUrl}/"
               style="background-color: #111827;
                      color: #ffffff;
                      text-decoration: none;
                      padding: 14px 32px;
                      border-radius: 8px;
                      font-weight: 600;
                      font-size: 15px;
                      display: inline-block;">
              Browse All Events
            </a>
          </div>
        `,
        footerContent: `
          <p style="color: #6b7280; font-size: 12px; margin: 0 0 12px 0;">
            <a href="${baseUrl}" style="color: #374151; text-decoration: none; font-weight: 500;">AroundHere.live</a> lists events from venues around your area. Details may change, so check the venue's website before heading out.
          </p>
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            <a href="${baseUrl}/account/email" style="color: #6b7280; text-decoration: underline;">Manage preferences</a>
            &nbsp;•&nbsp;
            <a href="${unsubscribePageUrl}" style="color: #6b7280; text-decoration: underline;">Unsubscribe</a>
          </p>
        `,
      }),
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

/**
 * Render a single event card for the recommendation email
 * Uses aspect-ratio container with object-contain like the app's EventCard
 */
function renderEventCard(
  item: RecommendationEvent,
  baseUrl: string,
  isFavoriteArtist: boolean
): string {
  const { event, explanation } = item
  const timezone = getEventTimezone(event.venue)

  const date = new Date(event.startsAt).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: timezone,
  })
  const time = eventTimeLabel(event, timezone)
  const venue = eventLocationName(event) ?? 'TBA'
  const cityValue = eventLocationCity(event)
  const city = cityValue ? `, ${cityValue}` : ''

  // Show AI explanation for non-favorites
  const explanationHtml = !isFavoriteArtist && explanation
    ? `<div style="color: #9ca3af; font-size: 12px; margin-top: 6px; font-style: italic; line-height: 1.4;">${escapeHtml(explanation)}</div>`
    : ''

  // 16:9 aspect ratio container - use background-image for Gmail compatibility (object-fit not supported)
  const imageHtml = event.imageUrl
    ? `<a href="${baseUrl}/events/${event.slug}" style="display: block; background-color: #111827; background-image: url('${event.imageUrl}'); background-size: contain; background-position: center; background-repeat: no-repeat; border-radius: 8px 8px 0 0; overflow: hidden; position: relative; width: 100%; padding-bottom: 56.25%;"></a>`
    : `<a href="${baseUrl}/events/${event.slug}" style="display: block; background-color: #111827; border-radius: 8px 8px 0 0; overflow: hidden; position: relative; width: 100%; padding-bottom: 56.25%;">
        <div style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); text-align: center; padding: 16px; width: 90%;">
          <div style="color: #ffffff; font-weight: 700; font-size: 14px; line-height: 1.3;">${escapeHtml(event.title)}</div>
          <div style="color: #d1d5db; font-size: 11px; margin-top: 4px;">at ${escapeHtml(venue)}</div>
        </div>
      </a>`

  return `
    <td style="width: 50%; padding: 8px; vertical-align: top;">
      <div style="border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; background: #fff;">
        ${imageHtml}
        <div style="padding: 12px;">
          <a href="${baseUrl}/events/${event.slug}" style="color: #111827; text-decoration: none; font-weight: 600; font-size: 14px; line-height: 1.3; display: block;">
            ${escapeHtml(event.title)}
          </a>
          <div style="color: #6b7280; font-size: 12px; margin-top: 6px;">
            ${breakUpDatePattern(date)} &bull; ${breakUpTimePattern(time)}
          </div>
          <div style="color: #6b7280; font-size: 12px; margin-top: 2px;">
            ${escapeHtml(venue)}${escapeHtml(city)}
          </div>
          ${explanationHtml}
        </div>
      </div>
    </td>
  `
}

/**
 * Render events in a 2-column grid
 */
function renderEventGrid(
  items: RecommendationEvent[],
  baseUrl: string,
  isFavoriteArtist: boolean
): string {
  if (items.length === 0) return ''

  const rows: string[] = []
  for (let i = 0; i < items.length; i += 2) {
    const item1 = items[i]
    const item2 = items[i + 1]
    if (!item1) continue
    const card1 = renderEventCard(item1, baseUrl, isFavoriteArtist)
    const card2 = item2
      ? renderEventCard(item2, baseUrl, isFavoriteArtist)
      : '<td style="width: 50%; padding: 8px;"></td>'
    rows.push(`<tr>${card1}${card2}</tr>`)
  }

  return `<table class="card-grid" style="width: 100%; border-collapse: collapse;">${rows.join('')}</table>`
}

/**
 * Render a single attendance event card
 * Uses aspect-ratio container with object-contain like the app's EventCard
 */
function renderAttendanceCard(
  event: UpcomingAttendanceEvent,
  baseUrl: string
): string {
  const timezone = getEventTimezone(event.venue)
  const date = new Date(event.startsAt).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: timezone,
  })
  const time = eventTimeLabel(event, timezone)
  const venue = eventLocationName(event) ?? 'TBA'
  const cityValue = eventLocationCity(event)
  const city = cityValue ? `, ${cityValue}` : ''
  const statusIcon = event.status === 'GOING' ? '✓' : '⭐'
  const statusLabel = event.status === 'GOING' ? 'Going' : 'Interested'
  const statusColor = event.status === 'GOING' ? '#059669' : '#d97706'
  const statusBgColor = event.status === 'GOING' ? '#ecfdf5' : '#fffbeb'

  // 16:9 aspect ratio container - use background-image for Gmail compatibility (object-fit not supported)
  const imageHtml = event.imageUrl
    ? `<a href="${baseUrl}/events/${event.slug}" style="display: block; background-color: #111827; background-image: url('${event.imageUrl}'); background-size: contain; background-position: center; background-repeat: no-repeat; border-radius: 8px 8px 0 0; overflow: hidden; position: relative; width: 100%; padding-bottom: 56.25%;"></a>`
    : `<a href="${baseUrl}/events/${event.slug}" style="display: block; background-color: #111827; border-radius: 8px 8px 0 0; overflow: hidden; position: relative; width: 100%; padding-bottom: 56.25%;">
        <div style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); text-align: center; padding: 16px; width: 90%;">
          <div style="color: #ffffff; font-weight: 700; font-size: 14px; line-height: 1.3;">${escapeHtml(event.title)}</div>
          <div style="color: #d1d5db; font-size: 11px; margin-top: 4px;">at ${escapeHtml(venue)}</div>
        </div>
      </a>`

  return `
    <td style="width: 50%; padding: 8px; vertical-align: top;">
      <div style="border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; background: #fff;">
        ${imageHtml}
        <div style="padding: 12px;">
          <a href="${baseUrl}/events/${event.slug}" style="color: #111827; text-decoration: none; font-weight: 600; font-size: 14px; line-height: 1.3; display: block;">
            ${escapeHtml(event.title)}
          </a>
          <div style="color: #6b7280; font-size: 12px; margin-top: 6px;">
            ${breakUpDatePattern(date)} &bull; ${breakUpTimePattern(time)}
          </div>
          <div style="color: #6b7280; font-size: 12px; margin-top: 2px;">
            ${escapeHtml(venue)}${escapeHtml(city)}
          </div>
          <div style="margin-top: 8px;">
            <span style="display: inline-block; background-color: ${statusBgColor}; color: ${statusColor}; font-size: 11px; font-weight: 500; padding: 2px 8px; border-radius: 4px;">
              ${statusIcon} ${statusLabel}
            </span>
          </div>
        </div>
      </div>
    </td>
  `
}

/**
 * Render user's upcoming attendance events (interested/going) in card grid
 */
function renderUpcomingAttendance(
  events: UpcomingAttendanceEvent[],
  baseUrl: string
): string {
  if (!events || events.length === 0) return ''

  // Render as 2-column grid like recommendations
  const rows: string[] = []
  for (let i = 0; i < events.length; i += 2) {
    const event1 = events[i]
    const event2 = events[i + 1]
    if (!event1) continue
    const card1 = renderAttendanceCard(event1, baseUrl)
    const card2 = event2
      ? renderAttendanceCard(event2, baseUrl)
      : '<td style="width: 50%; padding: 8px;"></td>'
    rows.push(`<tr>${card1}${card2}</tr>`)
  }

  return `
    <div style="margin-bottom: 32px;">
      <h3 style="color: #111827; font-size: 16px; font-weight: 600; margin: 0 0 8px 0; display: flex; align-items: center;">
        <span style="display: inline-block; width: 24px; height: 24px; background-color: #2563eb; border-radius: 50%; margin-right: 10px; text-align: center; line-height: 24px; color: white; font-size: 12px; flex-shrink: 0;">📅</span>
        Your Upcoming Events
      </h3>
      <p style="color: #6b7280; font-size: 14px; margin: 0 0 16px 0;">Events you've marked as interested or going.</p>
      <table class="card-grid" style="width: 100%; border-collapse: collapse;">${rows.join('')}</table>
    </div>
  `
}

/**
 * Render condensed weekend listings (all events grouped by day)
 * Column order: Time, Title, Venue
 */
function renderWeekendListings(
  listings: WeekendDayListings[],
  baseUrl: string,
  kinds: Pick<RecommendationEmailData, 'chosenKinds' | 'otherKinds'>
): string {
  const others = kinds.otherKinds
    ? `<p style="color: #4b5563; font-size: 14px; margin: 0 0 32px 0;">
        ${escapeHtml(kinds.otherKinds.text)}
        <a href="${escapeHtml(`${baseUrl}${kinds.otherKinds.path}`)}" style="color: #374151; text-decoration: underline;">See them</a>
      </p>`
    : ''
  if (!listings || listings.length === 0) return others
  const note = listingsNote(kinds.chosenKinds)

  const daysHtml = listings.map(day => {
    const eventsHtml = day.events.map(event => {
      // Add attendance indicator if user has marked this event
      let attendanceIndicator = ''
      if (event.attendanceStatus === 'GOING') {
        attendanceIndicator = '<span style="color: #059669; margin-right: 4px;" title="Going">✓</span>'
      } else if (event.attendanceStatus === 'INTERESTED') {
        attendanceIndicator = '<span style="color: #d97706; margin-right: 4px;" title="Interested">⭐</span>'
      }

      // Kept short: a busy week has 180 of these, and Gmail cuts an email off
      // at about 102 KB, unsubscribe link and all. What rows share is on the table.
      const kind = event.kind ? ` <small>${escapeHtml(event.kind)}</small>` : ''
      return `<tr valign="top"><td class="listing-time" width="65" nowrap>${escapeHtml(event.time)}</td>`
        + `<td class="listing-title">${attendanceIndicator}<a href="${baseUrl}/events/${event.slug}" style="color:#111827;text-decoration:none">${escapeHtml(event.title)}</a>${kind}</td>`
        + `<td class="listing-venue">${escapeHtml(event.venue)}</td></tr>`
    }).join('')

    return `
      <div style="margin-bottom: 20px;">
        <div style="${DAY_HEADING_STYLE}">
          ${escapeHtml(day.dayLabel)}
        </div>
        <table class="listing-table" cellpadding="4" style="width: 100%; border-collapse: collapse; color: #6b7280; font-size: 13px;">
          ${eventsHtml}
        </table>
      </div>
    `
  }).join('')

  return `
    <div style="margin-bottom: 32px;">
      <h3 style="color: #111827; font-size: 16px; font-weight: 600; margin: 0 0 8px 0; display: flex; align-items: center;">
        <span style="display: inline-block; width: 24px; height: 24px; background-color: #059669; border-radius: 50%; margin-right: 10px; text-align: center; line-height: 24px; color: white; font-size: 12px; flex-shrink: 0;">&#9776;</span>
        This Week's Listings
      </h3>
      <p style="color: #6b7280; font-size: 14px; margin: 0 0 16px 0;">${note.about} ${note.ask} <a href="${baseUrl}/account/likes" style="color: #374151; text-decoration: underline;">${note.link}</a></p>
      ${daysHtml}
    </div>
    ${others}
  `
}

/**
 * Generate plain text version of recommendation email
 */
function generateRecommendationPlainText(
  data: RecommendationEmailData,
  baseUrl: string,
  unsubscribeUrl: string
): string {
  const { favoriteArtistEvents, weekendPicks, comingUpPicks, upcomingAttendanceEvents, fullWeekendListings } = data
  const sections: string[] = []

  // User's upcoming attendance events (first section)
  const attendanceText = attendancePlainText(upcomingAttendanceEvents, baseUrl)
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
        return `  - ${item.event.title}\n    ${date} @ ${venue}${detail ? `\n    ${detail}` : ''}\n    ${baseUrl}/events/${item.event.slug}`
      })
      .join('\n\n')
    sections.push(`YOUR FAVORITE ARTISTS THIS WEEK\n${events}`)
  }

  if (weekendPicks.length > 0) {
    const events = weekendPicks
      .map((item) => {
        const date = new Date(item.event.startsAt).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'America/New_York',
        })
        const venue = eventLocationName(item.event) ?? 'TBA'
        const detail = pickDetailLine(item.explanation, item.event.summary)
        const detailStr = detail ? `\n    ${detail}` : ''
        return `  - ${item.event.title}\n    ${date} @ ${venue}${detailStr}\n    ${baseUrl}/events/${item.event.slug}`
      })
      .join('\n\n')
    sections.push(`WEEKEND PICKS\n${events}`)
  }

  if (comingUpPicks.length > 0) {
    const events = comingUpPicks
      .map((item) => {
        const date = new Date(item.event.startsAt).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'America/New_York',
        })
        const venue = eventLocationName(item.event) ?? 'TBA'
        const detail = pickDetailLine(item.explanation, item.event.summary)
        const detailStr = detail ? `\n    ${detail}` : ''
        return `  - ${item.event.title}\n    ${date} @ ${venue}${detailStr}\n    ${baseUrl}/events/${item.event.slug}`
      })
      .join('\n\n')
    sections.push(`COMING UP\n${events}`)
  }

  sections.push(interestsNoteText(data.hasTasteProfile, baseUrl))
  sections.push(areaNoteText(data.areaName, baseUrl))

  const hasListings = !!fullWeekendListings && fullWeekendListings.length > 0

  // Full weekend listings with attendance indicators (Time, Title, Venue order)
  if (fullWeekendListings && fullWeekendListings.length > 0) {
    const daysText = fullWeekendListings.map(day => {
      const eventsText = day.events
        .map(event => {
          const statusPrefix = event.attendanceStatus === 'GOING' ? '✓ ' : event.attendanceStatus === 'INTERESTED' ? '⭐ ' : ''
          return `  ${event.time} - ${statusPrefix}${event.title}${event.kind ? ` (${event.kind})` : ''} @ ${event.venue}`
        })
        .join('\n')
      return `${day.dayLabel.toUpperCase()}\n${eventsText}`
    }).join('\n\n')
    const note = listingsNote(data.chosenKinds)
    sections.push(`THIS WEEK'S LISTINGS\n${[note.about, note.ask, `${note.link}: ${baseUrl}/account/likes`].filter(Boolean).join(' ')}\n\n${daysText}`)
  }
  if (data.otherKinds) sections.push(`${data.otherKinds.text} See them: ${baseUrl}${data.otherKinds.path}`)

  const hasPersonalized = favoriteArtistEvents.length > 0 || weekendPicks.length > 0 || comingUpPicks.length > 0
  const intro = hasPersonalized
    ? 'Here are events picked for you, plus the week\'s listings for your area.'
    : 'Here\'s what\'s happening this week in your area.'

  const welcome = data.isFirstEmail
    ? `${firstEmailIntro(hasListings ? data.areaName : null)}\n\n`
    : ''

  return `
${welcome}Your week

${intro}

${sections.join('\n\n---\n\n')}

---
AroundHere.live lists events from venues around your area.
Details may change, so check the venue's website before heading out.

Browse all events: ${baseUrl}/
Manage preferences: ${baseUrl}/account/email
Unsubscribe: ${unsubscribeUrl}
  `.trim()
}

/** The person's own saved events as plain text, or nothing when there are none. */
function attendancePlainText(events: UpcomingAttendanceEvent[] | undefined, baseUrl: string): string {
  if (!events || events.length === 0) return ''
  const lines = events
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
      return `  ${statusIcon} ${event.title}\n    ${date} @ ${time} - ${venue}\n    ${baseUrl}/events/${event.slug}`
    })
    .join('\n\n')
  return `YOUR UPCOMING EVENTS\n${lines}`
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
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`
  const chooseUrl = areaPromptUrl(baseUrl)

  const unsubscribeToken = createUnsubscribeToken(data.userId, process.env.NUXT_SESSION_PASSWORD ?? '')
  const unsubscribePageUrl = `${baseUrl}/unsubscribe?token=${unsubscribeToken}`
  const attendanceText = attendancePlainText(data.upcomingAttendanceEvents, baseUrl)

  const text = `
${AREA_PROMPT_LINE}

${AREA_PROMPT_LINK}: ${chooseUrl}
${attendanceText ? `\n---\n\n${attendanceText}\n` : ''}
---
AroundHere.live lists events from venues around your area.
Details may change, so check the venue's website before heading out.

Manage preferences: ${baseUrl}/account/email
Unsubscribe: ${unsubscribePageUrl}
  `.trim()

  try {
    const result = await sendEmail('choose your area', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: email,
      subject: AREA_PROMPT_SUBJECT,
      html: emailLayout({
        logoUrl,
        content: `
          <p style="color: #4b5563; font-size: 15px; margin: 0 0 24px 0;">
            ${AREA_PROMPT_LINE}
          </p>

          <div style="text-align: center; margin: 0 0 32px 0;">
            <a href="${chooseUrl}"
               style="background-color: #111827;
                      color: #ffffff;
                      text-decoration: none;
                      padding: 14px 32px;
                      border-radius: 8px;
                      font-weight: 600;
                      font-size: 15px;
                      display: inline-block;">
              ${AREA_PROMPT_LINK}
            </a>
          </div>

          ${renderUpcomingAttendance(data.upcomingAttendanceEvents || [], baseUrl)}
        `,
        footerContent: `
          <p style="color: #6b7280; font-size: 12px; margin: 0 0 12px 0;">
            <a href="${baseUrl}" style="color: #374151; text-decoration: none; font-weight: 500;">AroundHere.live</a> lists events from venues around your area. Details may change, so check the venue's website before heading out.
          </p>
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            <a href="${baseUrl}/account/email" style="color: #6b7280; text-decoration: underline;">Manage preferences</a>
            &nbsp;•&nbsp;
            <a href="${unsubscribePageUrl}" style="color: #6b7280; text-decoration: underline;">Unsubscribe</a>
          </p>
        `,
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
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const logoUrl = `${baseUrl}/around-here-logo-email.png`

  try {
    await sendEmail('venue moderator submission', {
      from: config.emailFrom || 'AroundHere <whatsup@aroundhere.live>',
      to: moderatorEmail,
      subject: `New event submitted at ${params.venueName}: ${params.eventTitle}`,
      html: emailLayout({
        logoUrl,
        content: `
          <h2 style="color: #111827; margin-top: 0; font-size: 20px; font-weight: 600;">New Event Submission</h2>
          <p style="color: #4b5563; font-size: 15px;">Someone submitted an event at your venue.</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Event:</strong> ${escapeHtml(params.eventTitle)}</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Date:</strong> ${escapeHtml(params.date)}</p>
          <p style="color: #4b5563; font-size: 15px;"><strong>Submitted by:</strong> ${escapeHtml(params.submitterEmail)}</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${baseUrl}/venues/${encodeURIComponent(params.venueSlug)}/moderate" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">Review Submission</a>
          </div>
        `,
        footerContent: `<p style="color: #9ca3af; font-size: 12px; margin: 0;">You're receiving this because you're a moderator for ${escapeHtml(params.venueName)} on AroundHere.live.</p>`,
      }),
    })
    return { success: true }
  } catch (error) {
    console.error('Failed to send venue moderator submission email:', error)
    return { success: false, error }
  }
}
