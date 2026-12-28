/** The same for every date of a run or weekly event: its title and venue. */
export function repeatKey(event: { title: string; venue: { id: string } | null }): string {
  return `${event.title.trim().toLowerCase()}|${event.venue?.id ?? ''}`
}

/** Who is on, to tell a tour's dates in different places: its artists, or the title when none are listed. */
export function actKeys(event: { title: string; artists: Array<{ id: string }> }): string[] {
  return event.artists.length > 0 ? event.artists.map(artist => artist.id) : [`title:${event.title.trim().toLowerCase()}`]
}
