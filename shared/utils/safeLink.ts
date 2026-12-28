/**
 * A link from a venue's page or a submitted event, if it is one a person can
 * safely follow: a web page, an email address or a phone number. An address
 * typed without its scheme ("www.band.com") is completed. Anything else, such
 * as javascript:, gives undefined.
 */
export function safeLink(link: unknown): string | undefined {
  if (typeof link !== 'string') return undefined
  const address = link.trim()
  if (/^(?:https?:\/\/|mailto:|tel:)\S/i.test(address)) return address
  if (/^\/\/[\w-]+\./.test(address)) return `https:${address}`
  return /^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(address) ? `https://${address}` : undefined
}
