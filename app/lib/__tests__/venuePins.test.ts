import { describe, it, expect } from 'vitest'
import { labelSide, pinLabelElement } from '../venuePins'

describe('pinLabelElement', () => {
  it('shows the name, a line and the links', () => {
    const el = pinLabelElement({
      name: 'Iron Horse',
      line: 'Northampton, club',
      links: [{ href: '/venues/iron-horse', text: 'Venue page' }, { href: '/?venues=iron-horse', text: '40 events coming up' }],
    })
    expect(el.querySelector('b')?.textContent).toBe('Iron Horse')
    expect(el.querySelector('span')?.textContent).toBe('Northampton, club')
    expect([...el.querySelectorAll('a')].map(a => [a.getAttribute('href'), a.textContent]))
      .toEqual([['/venues/iron-horse', 'Venue page'], ['/?venues=iron-horse', '40 events coming up']])
  })

  it('never reads a name as markup', () => {
    const el = pinLabelElement({ name: '<img src=x onerror=alert(1)>', line: '', links: [] })
    expect(el.querySelector('img')).toBeNull()
    expect(el.textContent).toContain('<img')
  })
})

describe('labelSide', () => {
  const size = { width: 200, height: 80 }
  const pin = { x: 500, y: 500 }

  it('goes above the pin when nothing is in the way', () => {
    expect(labelSide(pin, size, [])).toBe('top')
  })

  it('moves to the side that covers the fewest other pins', () => {
    // Two pins just above, one just below: the label goes left or right
    const crowded = [{ x: 500, y: 440 }, { x: 520, y: 450 }, { x: 500, y: 560 }]
    expect(['left', 'right']).toContain(labelSide(pin, size, crowded))
    // And one to the left as well: right is the only clear side
    expect(labelSide(pin, size, [...crowded, { x: 380, y: 500 }])).toBe('right')
  })

  it('stays inside the map', () => {
    // Near the top edge: no room above, so below
    expect(labelSide({ x: 500, y: 40 }, size, [], { width: 1000, height: 800 })).toBe('bottom')
    // Near the right edge with pins above and below: left, not off the map
    const crowded = [{ x: 950, y: 440 }, { x: 950, y: 560 }]
    expect(labelSide({ x: 950, y: 500 }, size, crowded, { width: 1000, height: 800 })).toBe('left')
  })

  it('ignores pins well away from the pin', () => {
    expect(labelSide(pin, size, [{ x: 500, y: 100 }])).toBe('top')
  })
})
