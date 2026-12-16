const TITLE = /\btributes?\b|\bcover band\b|\bexperience\b|\bperforms\b|\b(music|songs) of\b/i
// Descriptions mention experiences and performing all the time, so only count plain wording
const DESCRIPTION = /\btribute (act|band|show|concert|to)\b|\bcover band\b/i

/**
 * Whether an event looks like a tribute or cover act. These often share a name
 * with an unrelated artist on Spotify: Crush, Moondance, The Machine.
 */
export function looksLikeTribute(event: { title: string; description: string | null }): boolean {
  return TITLE.test(event.title) || DESCRIPTION.test(event.description ?? '')
}
