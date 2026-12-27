// The note beside Follow on an artist page and Add to my venues on a venue
// page, saying what it does by email. It must never promise mail the account
// will not get. Artist alerts go only to accounts with them on and an area,
// for that area's shows. The Wednesday email goes only to accounts with picks
// on, an area, and a confirmed address (or one it has reached before), and
// picks only that area's events.

export interface NoteAccount {
  artistAlerts: boolean
  picks: boolean
  /** The Wednesday email reaches this address: confirmed, or sent to before */
  confirmed: boolean
  /** The account's area, or null when it has none that gets mail */
  areaId: string | null
  areaName: string | null
}

export interface FollowNote {
  text: string
  link?: { label: string; to: string }
  /** Show the follow button in the note (signed out) */
  follow?: true
}

const CHOOSE_AREA = { text: 'Choose your area to get emails about events near you.', link: { label: 'Choose your area', to: '/choose-area' } }
const VENUE_PICKS = 'Events here are more likely to be in your Wednesday picks.'

/** Null when there is nothing true to say: a venue outside the account's area is never in its picks */
export function followNote(kind: 'artist' | 'venue', account: NoteAccount | null, venueAreaId?: string | null): FollowNote | null {
  if (kind === 'venue') {
    if (!account) return { text: VENUE_PICKS, follow: true }
    if (!account.picks) return { text: 'Your Wednesday email is off.', link: { label: 'Turn it on in Settings', to: '/settings' } }
    if (!account.areaName) return CHOOSE_AREA
    if (venueAreaId && account.areaId && venueAreaId !== account.areaId) return null
    if (!account.confirmed) return { text: 'Confirm your email address to get the Wednesday email, where events here are more likely to be picked for you.' }
    return { text: VENUE_PICKS }
  }
  if (!account) {
    return { text: 'Follow to get an email when they announce a show near you, and to see their shows in your Wednesday email.', follow: true }
  }
  if (!account.artistAlerts) {
    return { text: 'Your artist alerts are off, so following won’t email you about new shows.', link: { label: 'Turn them on in Settings', to: '/settings' } }
  }
  if (!account.areaName) return CHOOSE_AREA
  const alert = `Following sends you an email when they announce a show around ${account.areaName}`
  return { text: account.picks && account.confirmed ? `${alert}, and lists their shows in your Wednesday email.` : `${alert}.` }
}
