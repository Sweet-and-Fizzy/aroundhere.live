// The back-to-top button appears once the visitor is a screen and a half down
// the page: far enough that scrolling back is a chore, not so soon it nags.
const SCREENS = 1.5

export function showBackToTop(scrollY: number, viewportHeight: number): boolean {
  if (viewportHeight <= 0) return false
  return scrollY >= viewportHeight * SCREENS
}
