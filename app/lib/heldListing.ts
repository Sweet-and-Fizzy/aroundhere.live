// A held listing is hidden from the public until someone reviews it. Admins and
// moderators can put it back from the event page. Pure, so it can be tested.

export function canShowHeldListing(role: string | null | undefined, reviewStatus: string | null | undefined): boolean {
  return (role === 'ADMIN' || role === 'MODERATOR') && reviewStatus === 'FLAGGED'
}
