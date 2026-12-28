import { describe, it, expect } from 'vitest'
import { labelSide, pathToOpen, pinLabelElement } from '../venuePins'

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

describe('pathToOpen', () => {
  const press = (html: string, init: ConstructorParameters<typeof globalThis.MouseEvent>[1] = {}) => {
    const box = document.createElement('div')
    box.innerHTML = html
    let path: string | null = null
    box.addEventListener('click', (event) => { path = pathToOpen(event); event.preventDefault() })
    box.querySelector('i')!.dispatchEvent(new globalThis.MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
    return path
  }

  it('is the page a link on the map leads to here, so it opens without loading the site again', () => {
    expect(press('<a href="/venues/iron-horse"><i>Venue page</i></a>')).toBe('/venues/iron-horse')
    expect(press('<a href="/?venues=iron-horse#list"><i>40 events</i></a>')).toBe('/?venues=iron-horse#list')
  })

  it.each([
    ['another site', '<a href="https://www.openstreetmap.org/copyright"><i>OSM</i></a>', {}],
    ['a link for a new tab', '<a href="/venues/a" target="_blank"><i>A</i></a>', {}],
    ['a press for a new tab', '<a href="/venues/a"><i>A</i></a>', { metaKey: true }],
    ['a press for a new tab with Control', '<a href="/venues/a"><i>A</i></a>', { ctrlKey: true }],
    ['a map button', '<a href="#" role="button"><i>+</i></a>', {}],
    ['no link', '<b><i>Name</i></b>', {}],
  ])('leaves %s to the browser', (_, html, init) => {
    expect(press(html, init)).toBeNull()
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
