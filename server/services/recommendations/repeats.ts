/** The same for every date of a run or weekly event: its title and venue. */
export function repeatKey(event: { title: string; venue: { id: string } | null }): string {
  return `${event.title.trim().toLowerCase()}|${event.venue?.id ?? ''}`
}
