// Ticket sellers whose links in a description are the way to buy
const TICKET_HOSTS = [
  'dice.fm',
  'eventbrite.com',
  'axs.com',
  'ticketmaster.com',
  'eventim.us',
  'etix.com',
  'tixr.com',
  'ticketweb.com',
  'seetickets.us',
  'cur8.com',
  'posh.vip',
  'showclix.com',
  'ticketleap.events',
  'universe.com',
  'simpletix.com',
  'prekindle.com',
  'holdmyticket.com',
  'ovationtix.com',
  'tix.com',
]

export function isTicketHost(url: URL): boolean {
  const host = url.hostname.replace(/^www\./, '')
  return TICKET_HOSTS.some(ticketHost => host === ticketHost || host.endsWith(`.${ticketHost}`))
}

/** A web address, or undefined for anything else. */
export function parseUrl(value: string | undefined): URL | undefined {
  if (!value || !/^https?:\/\//i.test(value.trim())) return undefined
  try {
    return new URL(value.trim())
  } catch {
    return undefined
  }
}
