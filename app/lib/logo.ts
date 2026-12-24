// How the header logo joins the animated mark to the wordmark. The static logo
// (public/around-here-logo.svg) is a waveform whose last line runs into the bar
// of the "A" of "AroundHere.Live". Here the animated mark takes the waveform's
// place: scaled, without distortion, until its line is as thick as that bar, and
// placed so its last line lies on the bar and ends inside the A's left leg.

/** AnimatedLogo.vue, in its own units. */
export const MARK = {
  width: 253.1,
  height: 103,
  strokeWidth: 3.3,
  /** Height of the line the waveform ends on. */
  endLineY: 56.8,
}

/** The wordmark's letters, in the static logo's units. */
export const WORDMARK = {
  top: 8.8,
  bottom: 31.8,
  right: 322.8,
  /** The bar of the A, which the static waveform's last line continues. */
  barTop: 22.3,
  barBottom: 24.8,
  /** The A's left leg where the bar crosses it. */
  legOuterX: 100.7,
  legInnerX: 102.8,
}

export interface LogoLayout {
  /** Where the mark sits, in the wordmark's units. */
  mark: { x: number, y: number, width: number, height: number }
  viewBox: string
  /** Rendered height in the header, in pixels. */
  height: number
  widthAt: (height: number) => number
}

export function logoLayout(): LogoLayout {
  const scale = (WORDMARK.barBottom - WORDMARK.barTop) / MARK.strokeWidth
  const width = MARK.width * scale
  const height = MARK.height * scale
  const x = (WORDMARK.legOuterX + WORDMARK.legInnerX) / 2 - width
  const y = (WORDMARK.barTop + WORDMARK.barBottom) / 2 - MARK.endLineY * scale
  const box = { x: Math.floor(x), y: Math.floor(y), right: Math.ceil(WORDMARK.right), bottom: Math.ceil(y + height) }
  const boxWidth = box.right - box.x
  const boxHeight = box.bottom - box.y
  return {
    mark: { x, y, width, height },
    viewBox: `${box.x} ${box.y} ${boxWidth} ${boxHeight}`,
    height: 44,
    widthAt: h => h * boxWidth / boxHeight,
  }
}
