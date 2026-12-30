/**
 * The site's look for email: the light colours of app/assets/css/look.css and
 * the pieces every email is built from. Mail programs drop stylesheets, web
 * fonts and most layout CSS, so styles are written on each element, layout is
 * done with tables, and pictures are plain img tags.
 */

// Mail apps keep showing the picture they saved from an address, so a new picture needs a new name
export const EMAIL_LOGO = 'around-here-logo-email-003bb8bb.png'

const INK = '#15171c'
const PAPER = '#ffffff'
const SOFT = '#f1f2f4'
const LINE = '#dcdee3'
const MUTE = '#5d616b'
const MARKER = '#fffc44'
const ORANGE = '#eb6400'

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/** The email's main heading. Takes HTML, as every piece here does. */
export function heading(html: string): string {
  return `<h1 style="color: ${INK}; font-size: 26px; line-height: 1.2; font-weight: 700; letter-spacing: -0.01em; margin: 0 0 12px 0;">${html}</h1>`
}

export function sectionHeading(html: string): string {
  return `<h2 style="color: ${INK}; font-size: 20px; line-height: 1.25; font-weight: 700; letter-spacing: -0.01em; margin: 0 0 4px 0;">${html}</h2>`
}

/** The heading over one day's events. */
export function dayHeading(html: string): string {
  return `<h3 style="color: ${INK}; font-size: 15px; font-weight: 700; margin: 0 0 4px 0; padding: 0 0 6px 0; border-bottom: 2px solid ${INK};">${html}</h3>`
}

export function paragraph(html: string): string {
  return `<p style="color: ${INK}; font-size: 16px; margin: 0 0 16px 0;">${html}</p>`
}

/** A quieter line: what a section holds, or what to do if this email is a surprise. */
export function note(html: string): string {
  return `<p style="color: ${MUTE}; font-size: 14px; margin: 0 0 16px 0;">${html}</p>`
}

/** A paragraph set apart on grey. */
export function aside(html: string): string {
  return `<p style="color: ${INK}; font-size: 14px; background-color: ${SOFT}; border-radius: 6px; padding: 14px 16px; margin: 0 0 24px 0;">${html}</p>`
}

/**
 * Bold ink with an orange line under it, as links are on the site. The line
 * takes the colour of the link and the words that of the span inside it, which
 * works even where text-decoration-color does not.
 */
export function link(href: string, html: string): string {
  return `<a href="${escapeHtml(href)}" style="color: ${ORANGE}; font-weight: 600; text-decoration: underline;"><span style="color: ${INK};">${html}</span></a>`
}

export function button(href: string, html: string): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0;"><tr>
      <td style="background-color: ${INK}; border-radius: 6px; mso-padding-alt: 12px 22px;">
        <a href="${escapeHtml(href)}" style="color: ${PAPER}; font-weight: 600; font-size: 16px; text-decoration: none; display: inline-block; padding: 12px 22px;">${html}</a>
      </td>
    </tr></table>`
}

/** Facts for a moderator: "Reason: Wrong date". Values are written as text. */
export function facts(rows: Array<[label: string, value: string]>): string {
  return rows.map(([label, value]) => paragraph(`<strong>${label}:</strong> ${escapeHtml(value)}`)).join('')
}

export function footerText(html: string): string {
  return `<p style="color: ${MUTE}; font-size: 13px; margin: 0 0 8px 0;">${html}</p>`
}

export function footerLinks(links: Array<[href: string, label: string]>): string {
  return `<p style="font-size: 13px; margin: 0;">${links
    .map(([href, label]) => `<a href="${escapeHtml(href)}" style="color: ${INK}; text-decoration: underline;">${label}</a>`)
    .join('&nbsp;&nbsp;&nbsp; ')}</p>`
}

// Mail programs turn dates and times into calendar links unless something
// unseen breaks them up
const ZWSP = '\u200B'
export function unlinkable(text: string): string {
  return escapeHtml(text)
    .replace(/,/g, `,${ZWSP}`)
    .replace(/(\d+)/g, `${ZWSP}$1`)
    .replace(/(AM|PM)/g, `${ZWSP}$1`)
}

/** Only a picture a mail program can load: a full web address, and not one so long it fills the email. */
function pictureAddress(imageUrl: string | null | undefined): string | null {
  return imageUrl && imageUrl.length <= 1000 && /^https?:\/\//i.test(imageUrl) ? imageUrl : null
}

/** One event: its picture, title, when and where. Everything given is plain text. */
export function eventRow(event: {
  url: string
  title: string
  imageUrl?: string | null
  /** Drawn in the picture's place when there is none, as "Sat" over "Jan 2" */
  date?: { weekday: string; day: string }
  when: string
  where: string
  /** Why it is here */
  note?: string
  status?: 'GOING' | 'INTERESTED'
  /** On a phone, the picture goes above the details and as wide as it can */
  bigOnPhone?: boolean
}): string {
  const url = escapeHtml(event.url)
  const picture = pictureAddress(event.imageUrl)
  // The title beside it is the same link, so this one is not read out twice
  const quietLink = `<a href="${url}" tabindex="-1" aria-hidden="true" style="text-decoration: none; display: block;">`
  let left = ''
  if (picture) {
    left = `${quietLink}<img src="${escapeHtml(picture)}" alt="" width="104" style="width: 104px; height: auto; display: block; border-radius: 4px;"></a>`
  } else if (event.date) {
    left = `${quietLink}<div style="background-color: ${INK}; color: ${PAPER}; border-radius: 4px; padding: 14px 0; width: 104px; text-align: center; font-size: 13px; line-height: 1.3;">${escapeHtml(event.date.weekday)}<br><b style="font-size: 20px;">${unlinkable(event.date.day)}</b></div></a>`
  }
  const status = event.status
    ? ` <span style="background-color: ${event.status === 'GOING' ? MARKER : SOFT}; color: ${INK}; font-size: 12px; font-weight: 600; padding: 2px 6px; border-radius: 3px; white-space: nowrap;">${event.status === 'GOING' ? 'Going' : 'Interested'}</span>`
    : ''
  const line = `border-bottom: 1px solid ${LINE};`
  return `<tr${picture && event.bigOnPhone ? ' class="poster-row"' : ''} valign="top">${left ? `<td width="120" style="width: 120px; padding: 14px 0; ${line}">${left}</td>` : ''}`
    + `<td${left ? '' : ' colspan="2"'} style="padding: 14px 0; ${line}">`
    + `<a href="${url}" style="color: ${INK}; font-weight: 700; font-size: 16px; line-height: 1.3; text-decoration: none;">${escapeHtml(event.title)}</a>`
    + `<div style="color: ${MUTE}; font-size: 14px; margin-top: 4px;">${unlinkable(event.when)}${status}</div>`
    + `<div style="color: ${MUTE}; font-size: 14px;">${escapeHtml(event.where)}</div>`
    + (event.note ? `<div style="color: ${INK}; font-size: 14px; margin-top: 4px;">${escapeHtml(event.note)}</div>` : '')
    + '</td></tr>'
}

/** `bigOnPhone` goes with rows that have it set. */
export function eventRows(rows: string[], bigOnPhone = false): string {
  return `<table${bigOnPhone ? ' class="poster-rows"' : ''} role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width: 100%; margin: 0 0 12px 0;">${rows.join('')}</table>`
}

/**
 * One line of a day's listings. Kept short: a busy week has 180 of these, and
 * Gmail cuts an email off at about 102 KB, unsubscribe link and all. What the
 * lines share is on the table and in the stylesheet.
 */
export function listingRow(event: {
  url: string
  time: string
  title: string
  venue: string
  kind?: string
  status?: 'GOING' | 'INTERESTED'
}): string {
  const mark = event.status ? `<b title="${event.status === 'GOING' ? 'Going' : 'Interested'}">${event.status === 'GOING' ? '✓' : '★'}</b> ` : ''
  const kind = event.kind ? ` <small>${escapeHtml(event.kind)}</small>` : ''
  return `<tr valign="top"><td class="listing-time" width="65" nowrap>${escapeHtml(event.time)}</td>`
    + `<td class="listing-title">${mark}<a href="${escapeHtml(event.url)}" style="color:${INK};text-decoration:none">${escapeHtml(event.title)}</a>${kind}</td>`
    + `<td class="listing-venue">${escapeHtml(event.venue)}</td></tr>`
}

export function listingTable(rows: string[]): string {
  return `<table class="listing-table" cellpadding="4" cellspacing="0" width="100%" style="width: 100%; color: ${MUTE}; font-size: 14px; margin: 0 0 24px 0;">${rows.join('')}</table>`
}

/** The frame every email shares. `content` and `footer` are HTML; `title` is text. */
export function emailLayout(options: { baseUrl: string; homeUrl?: string; title: string; content: string; footer: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${escapeHtml(options.title)}</title>
    <style>
      .listing-table a { font-weight: 600; }
      .listing-table small { font-size: 12px; }
      .listing-table .listing-time { padding-left: 0; }
      .listing-table .listing-venue { width: 36%; }
      a[x-apple-data-detectors] {
        color: inherit !important;
        text-decoration: none !important;
        font: inherit !important;
      }
      @media only screen and (max-width: 480px) {
        .email-pad { padding-left: 16px !important; padding-right: 16px !important; }
        .poster-rows, .poster-rows tbody, .poster-row, .poster-row td { display: block !important; width: 100% !important; }
        .poster-row td:first-child { padding: 14px 0 0 0 !important; border-bottom: 0 !important; }
        .poster-row td:last-child { padding: 10px 0 18px 0 !important; }
        /* As wide as fits, but not taller than most of the screen, nor blown up past its own size */
        .poster-row img { width: auto !important; max-width: 100% !important; max-height: 420px !important; }
        .listing-table, .listing-table tbody, .listing-table tr { display: block !important; }
        .listing-table tr { padding: 8px 0 !important; border-bottom: 1px solid ${LINE} !important; }
        .listing-table td { display: block !important; width: auto !important; padding: 0 !important; }
        .listing-table .listing-title { font-size: 16px !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: ${SOFT};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: ${SOFT};"><tr><td align="center">
      <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width: 100%; max-width: 600px; text-align: left; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.5;">
        <tr><td class="email-pad" style="background-color: ${INK}; background-image: linear-gradient(${INK}, ${INK}); padding: 18px 32px;">
          <a href="${options.homeUrl ?? `${options.baseUrl}/`}" style="color: ${PAPER}; font-size: 20px; font-weight: 700; text-decoration: none;"><img src="${options.baseUrl}/${EMAIL_LOGO}" alt="AroundHere.live" width="231" height="44" style="display: block; border: 0;"></a>
        </td></tr>
        <tr><td class="email-pad" style="background-color: ${PAPER}; padding: 32px;">
          ${options.content}
        </td></tr>
        <tr><td class="email-pad" style="padding: 20px 32px 32px 32px;">
          ${options.footer}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr></table>
  </body>
</html>`
}
