// Addresses for a calendar feed: the one to copy into a calendar app, and the
// webcal: form of it, which opens the visitor's calendar app to subscribe.

export interface CalendarLinks {
  address: string
  subscribe: string
}

export function venueCalendarPath(slug: string): string {
  return `/venues/${encodeURIComponent(slug)}/calendar.ics`
}

export function calendarLinks(siteUrl: string, path: string): CalendarLinks {
  const address = `${siteUrl.replace(/\/+$/, '')}${path}`
  return { address, subscribe: address.replace(/^https?:\/\//i, 'webcal://') }
}
