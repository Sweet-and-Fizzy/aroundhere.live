interface Span {
  top: number
  bottom: number
}

/**
 * How far to scroll so a section just opened is in view: enough to show its
 * foot, but never so far that its heading leaves the top.
 */
export function scrollToShow(section: Span, view: Span): number {
  if (section.top < view.top) return section.top - view.top
  return Math.max(0, Math.min(section.bottom - view.bottom, section.top - view.top))
}

/** Scroll the filters, under their search box, to a section. Does nothing where they do not scroll. */
export function showSection(section: HTMLElement): void {
  const panel = section.closest<HTMLElement>('[data-filters-scroll]')
  if (!panel) return
  const box = panel.getBoundingClientRect()
  const search = panel.querySelector('[data-filters-search]')?.getBoundingClientRect()
  const by = scrollToShow(section.getBoundingClientRect(), {
    top: box.top + (search?.height ?? 0),
    bottom: Math.min(box.bottom, window.innerHeight),
  })
  if (by) panel.scrollBy({ top: by, behavior: stillPreferred() ? 'auto' : 'smooth' })
}

/** The person has asked their device for less movement. */
export function stillPreferred(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
