// The label on a selected venue's map pin. Built from text, so nothing in a
// venue's name can be read as markup.

export interface PinLabel {
  name: string
  line: string
  links: Array<{ href: string, text: string }>
}

export function pinLabelElement(label: PinLabel): HTMLElement {
  const box = document.createElement('div')
  const name = document.createElement('b')
  name.textContent = label.name
  box.append(name)
  if (label.line) {
    const line = document.createElement('span')
    line.textContent = label.line
    box.append(line)
  }
  for (const { href, text } of label.links) {
    const link = document.createElement('a')
    link.href = href
    link.setAttribute('href', href)
    link.textContent = text
    box.append(link)
  }
  return box
}

export type LabelSide = 'top' | 'bottom' | 'left' | 'right'
interface Point { x: number, y: number }

/**
 * Which side of a selected pin its label goes, in screen pixels: the side whose
 * box stays on the map and covers the fewest other pins, above when that ties. The label never hides
 * a neighbouring pin it could have avoided.
 */
export function labelSide(
  pin: Point,
  size: { width: number, height: number },
  others: Point[],
  map?: { width: number, height: number },
  gap = 14,
): LabelSide {
  const { width: w, height: h } = size
  const boxes: Record<LabelSide, { left: number, top: number, right: number, bottom: number }> = {
    top: { left: pin.x - w / 2, right: pin.x + w / 2, top: pin.y - gap - h, bottom: pin.y - gap },
    bottom: { left: pin.x - w / 2, right: pin.x + w / 2, top: pin.y + gap, bottom: pin.y + gap + h },
    left: { left: pin.x - gap - w, right: pin.x - gap, top: pin.y - h / 2, bottom: pin.y + h / 2 },
    right: { left: pin.x + gap, right: pin.x + gap + w, top: pin.y - h / 2, bottom: pin.y + h / 2 },
  }
  // A pin partly under the box counts, so pad it by a dot's radius
  const r = 10
  const covered = (side: LabelSide) => {
    const b = boxes[side]
    // Off the edge of the map is worse than any number of pins
    const off = map && (b.left < 0 || b.top < 0 || b.right > map.width || b.bottom > map.height) ? 1000 : 0
    return off + others.filter(p => p.x > b.left - r && p.x < b.right + r && p.y > b.top - r && p.y < b.bottom + r).length
  }
  return (['top', 'bottom', 'right', 'left'] as const).reduce((best, side) => covered(side) < covered(best) ? side : best, 'top' as LabelSide)
}
