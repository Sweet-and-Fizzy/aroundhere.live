/**
 * HTML and text processing utilities
 * Consolidated from save-events.ts and dedup.ts
 */

import stripUnlisted from 'sanitize-html'

/**
 * Check if text contains HTML tags
 */
export function containsHtml(text: string): boolean {
  return /<[^>]+>/.test(text)
}

/**
 * Decode common HTML entities including numeric entities (&#038;, &#x26;, etc.)
 */
export function decodeHtmlEntities(text: string): string {
  return text
    // Named entities
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '\u2013')
    .replace(/&mdash;/g, '\u2014')
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&lsquo;/g, '\u2018')
    .replace(/&rdquo;/g, '\u201D')
    .replace(/&ldquo;/g, '\u201C')
    // Numeric decimal entities (&#038; -> &)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    // Numeric hex entities (&#x26; -> &)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
}

const NAMED_ENTITIES: Record<string, number> = {
  amp: 0x26,
  lt: 0x3c,
  gt: 0x3e,
  quot: 0x22,
  apos: 0x27,
  nbsp: 0x20,
  ndash: 0x2013,
  mdash: 0x2014,
  rsquo: 0x2019,
  lsquo: 0x2018,
  rdquo: 0x201d,
  ldquo: 0x201c,
}

/**
 * Decode the same entities as decodeHtmlEntities, each one once, in a single
 * pass: text that spells out an entity (&amp;lt;) comes out as that spelling
 * (&lt;), not as the character. An entity it does not know is left as written;
 * a numeric one that names no character is dropped.
 */
export function decodeHtmlEntitiesOnce(text: string): string {
  return text.replace(/&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,7})|([a-zA-Z]{2,6}));/g, (entity, decimal, hex, name) => {
    if (name) return name in NAMED_ENTITIES ? String.fromCodePoint(NAMED_ENTITIES[name]!) : entity
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16)
    const isCharacter = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
    return isCharacter ? String.fromCodePoint(code) : ''
  })
}

/**
 * Strip HTML tags from text
 */
export function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, '')
}

/**
 * Strip HTML tags and decode entities, clean up whitespace
 * Use for plain text fields like description
 */
export function stripHtmlAndClean(text: string): string {
  return decodeHtmlEntities(stripHtmlTags(text))
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalize text for comparison (lowercase, remove punctuation, normalize whitespace)
 * Use for fuzzy matching and deduplication
 */
export function normalizeForComparison(text: string): string {
  return decodeHtmlEntities(text)
    .toLowerCase()
    .replace(/[^\w\s]/g, '') // Remove punctuation
    .replace(/\s+/g, ' ')
    .trim()
}

// Players venues put in their event text
const PLAYER_HOSTS = [
  'www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com',
  'open.spotify.com', 'w.soundcloud.com', 'bandcamp.com', 'embed.music.apple.com',
]

/** Pages hold back a picture or player until it is scrolled to, with its address in data-src. */
function withRealSource(tagName: string, attribs: Record<string, string>) {
  const later = attribs['data-src']
  return { tagName, attribs: later && (!attribs.src || /^(?:data|about):/i.test(attribs.src)) ? { ...attribs, src: later } : attribs }
}

// Tags whose text is dropped with them
const NOT_SHOWN = ['script', 'style', 'textarea', 'option', 'xmp', 'template']

// Far longer than any venue's text, and short enough to read quickly
const LONGEST = 100_000

/** Text the venue's page hides, which would show once its styles are gone. */
function isHidden(attribs: Record<string, string>): boolean {
  return 'hidden' in attribs || /(?:^|;)\s*display\s*:\s*none/i.test(attribs.style ?? '')
}

/**
 * A venue's markup with only what its text needs: formatting, links, pictures
 * and players. Scripts, styles, forms, classes and anything not listed go; the
 * text inside them stays, except a script's or style's own.
 */
export function sanitizeHtml(html: string): string {
  const asBlock = (_: string, attribs: Record<string, string>) => ({ tagName: 'div', attribs })
  const notShown = [
    ...NOT_SHOWN,
    // One left open would take the rest of the text with it
    ...(/<\/svg/i.test(html) ? ['svg'] : []),
    // A page that holds its pictures back repeats them in noscript
    ...(/<(?:img|iframe)\s[^<>]*\bdata-src=/i.test(html) ? ['noscript'] : []),
  ]
  return stripUnlisted(html.slice(0, LONGEST), {
    allowedTags: [
      'p', 'div', 'span', 'section', 'article', 'br', 'wbr', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'small', 'sub', 'sup', 'mark',
      'blockquote', 'pre', 'code', 'time', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
      'a', 'img', 'figure', 'figcaption', 'picture', 'source', 'iframe',
    ],
    allowedAttributes: {
      // Set below on what the page hides, and dropped with it
      '*': ['data-hidden'],
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'srcset', 'sizes', 'alt', 'title', 'width', 'height', 'loading'],
      source: ['srcset', 'sizes', 'media', 'type'],
      iframe: ['src', 'title', 'width', 'height', 'allowfullscreen', 'loading'],
      ol: ['start'],
      time: ['datetime'],
      th: ['colspan', 'rowspan'],
      td: ['colspan', 'rowspan'],
    },
    // Our own mark, which gives a Squarespace video its shape on the event page
    allowedClasses: { div: ['video-embed'] },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowedIframeHostnames: PLAYER_HOSTS,
    nonTextTags: notShown,
    transformTags: {
      'img': withRealSource,
      'iframe': withRealSource,
      'a': (tagName, attribs) => ({ tagName, attribs: attribs.target ? { ...attribs, rel: 'noopener noreferrer' } : attribs }),
      'address': asBlock,
      'header': asBlock,
      'footer': asBlock,
      'main': asBlock,
      'center': asBlock,
      '*': (tagName, { 'data-hidden': _, ...attribs }) => isHidden(attribs)
        ? { tagName: notShown.includes(tagName) ? tagName : 'div', attribs: { 'data-hidden': '' } }
        : { tagName, attribs },
    },
    // A frame from anywhere else would be left as an empty box
    exclusiveFilter: frame => 'data-hidden' in frame.attribs || (frame.tag === 'iframe' && !frame.attribs.src),
    // Far deeper than any venue's page
    nestingLimit: 100,
  })
}

/**
 * Process description - if it contains HTML, preserve it in descriptionHtml
 * and create a clean plain text version for description.
 */
export function processDescriptions(
  description?: string | null
): { description: string | null; descriptionHtml: string | null } {
  if (!description) {
    return { description: null, descriptionHtml: null }
  }

  const cleanDescription = stripHtmlAndClean(description)

  // If description contains HTML, preserve it as descriptionHtml (sanitized)
  if (containsHtml(description)) {
    return {
      description: cleanDescription,
      descriptionHtml: sanitizeHtml(description),
    }
  }

  // Plain text description, no HTML
  return {
    description: cleanDescription,
    descriptionHtml: null,
  }
}

/**
 * Clean event titles by removing date prefixes and time suffixes
 * This is applied when saving events to ensure consistent, clean titles in the database
 */
export function cleanEventTitle(title: string): string {
  const cleaned = title
    // Remove status prefixes like "(SOLD OUT)", "(CANCELED)", "(POSTPONED)", etc.
    .replace(/^\s*\((?:SOLD\s*OUT|CANCELED|CANCELLED|POSTPONED|RESCHEDULED|NEW\s*DATE|MOVED)\)\s*/i, '')
    // Remove generic category prefixes like "Live music: " or "Live Music - "
    .replace(/^(?:live\s+music|music|comedy|theater|performance|show)\s*[:\-–—]\s*/i, '')
    // Remove date prefixes like "Saturday December 20th - " or "Friday, January 3rd - "
    .replace(/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?\s*[-–—]\s*/i, '')
    // Remove time ranges like "7-10", "7-8:30", "8:30-11pm", "7pm-10pm"
    .replace(/,?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*-\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?/gi, '')
    // Remove standalone times like "7pm", "8:30pm"
    .replace(/,?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)/gi, '')
    // Remove parenthetical notes about times like "(Sign-Up @ 6)"
    .replace(/\s*\([^)]*(?:sign[- ]?up|doors|@|\d{1,2}(?::\d{2})?(?:am|pm)?)[^)]*\)/gi, '')
    // Clean up trailing punctuation and whitespace
    .replace(/[,\s]+$/, '')
    .trim()

  // Only return cleaned version if it's not empty
  return cleaned.length > 0 ? cleaned : title
}

/**
 * Simple slug: lowercase, replace non-alphanumeric with hyphens, trim hyphens
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Generate URL-safe slug from text
 */
export function generateSlug(text: string, date?: Date): string {
  let slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)

  if (date) {
    const dateStr = date.toISOString().split('T')[0]
    slug = `${slug}-${dateStr}`
  }

  return slug
}
