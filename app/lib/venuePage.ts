import { kindLabel } from './venuesPage'

// Rules for a venue's own page that are worth testing on their own.

interface Place {
  address?: string | null
  city?: string | null
  state?: string | null
  latitude?: number | null
  longitude?: number | null
}

/** "Concert hall in Northampton, holds 170" */
export function venueFacts(v: { venueType: string, city?: string | null, capacity?: number | null }): string {
  const kind = v.venueType === 'OTHER' ? 'Venue' : kindLabel(v.venueType)
  let line = v.city ? `${kind} in ${v.city}` : kind
  if (v.capacity) line += `, holds ${v.capacity.toLocaleString('en-US')}`
  return line
}

/** "18 events coming up at Iron Horse" */
export function eventsHeading(count: number, name: string): string {
  if (count === 0) return `No events coming up at ${name}`
  return `${count} event${count === 1 ? '' : 's'} coming up at ${name}`
}

/** The home page's list filtered to this venue, in the form it reads from an address */
export function homeListPath(slug: string): string {
  return `/?venues=${encodeURIComponent(slug)}`
}

export function addressLine(v: Place): string {
  return [v.address, v.city, v.state].filter(Boolean).join(', ')
}

/** Directions to the street address, or to the map position without one */
export function directionsUrl(v: Place): string | null {
  let destination: string
  if (v.address) destination = addressLine(v)
  else if (v.latitude != null && v.longitude != null) destination = `${v.latitude},${v.longitude}`
  else return null
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
}

/** "iheg.com/iron-horse" for https://www.iheg.com/iron-horse/ */
export function websiteName(url: string): string {
  try {
    const u = new URL(url)
    return (u.host.replace(/^www\./, '') + u.pathname).replace(/\/+$/, '')
  } catch {
    return url
  }
}

export function phoneHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

/**
 * The visitor reached this venue from the venues page, given the path the
 * router recorded as the previous page. Then the way back behaves like the
 * browser's back button.
 */
export function cameFromVenues(backPath: string | null | undefined): boolean {
  if (!backPath) return false
  return backPath === '/venues' || backPath.startsWith('/venues?')
}
