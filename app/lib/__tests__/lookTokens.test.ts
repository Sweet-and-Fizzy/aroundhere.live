import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { contrastRatio, readLookTokens } from '../lookTokens'

const css = readFileSync(resolve(process.cwd(), 'app/assets/css/look.css'), 'utf8')
const light = readLookTokens(css, 'light')
const dark = readLookTokens(css, 'dark')

describe('contrastRatio', () => {
  it('gives 21 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
  })

  it('gives 1 for a colour on itself', () => {
    expect(contrastRatio('#eb6400', '#eb6400')).toBe(1)
  })
})

describe.each([['light', light], ['dark', dark]] as const)('look colours in %s mode', (_mode, t) => {
  it('defines every named colour', () => {
    for (const name of ['paper', 'ink', 'soft', 'line', 'mute', 'marker', 'on-marker', 'link', 'on', 'focus', 'danger', 'on-ink', 'header', 'on-header']) {
      expect(t[name], name).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('keeps body text readable on the page and on tinted rows', () => {
    expect(contrastRatio(t.ink!, t.paper!)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(t.ink!, t.soft!)).toBeGreaterThanOrEqual(7)
  })

  it('keeps grey text at AA on the page and on tinted rows', () => {
    expect(contrastRatio(t.mute!, t.paper!)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(t.mute!, t.soft!)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps warning text at AA', () => {
    expect(contrastRatio(t.danger!, t.paper!)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(t.danger!, t.soft!)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps text over the yellow marker readable', () => {
    expect(contrastRatio(t['on-marker']!, t.marker!)).toBeGreaterThanOrEqual(7)
  })

  it('keeps the solid button label readable', () => {
    expect(contrastRatio(t['on-ink']!, t.ink!)).toBeGreaterThanOrEqual(7)
  })

  it('keeps the header readable', () => {
    expect(contrastRatio(t['on-header']!, t.header!)).toBeGreaterThanOrEqual(7)
  })

  it('keeps the focus ring and the link underline visible against the page', () => {
    expect(contrastRatio(t.focus!, t.paper!)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(t.focus!, t.soft!)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(t.focus!, t.header!)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(t.link!, t.paper!)).toBeGreaterThanOrEqual(3)
  })
})

describe('readLookTokens', () => {
  it('reads every colour the stylesheet declares, so none is silently skipped', () => {
    const declared = new Set([...css.matchAll(/--look-([a-z-]+)\s*:/g)].map(found => found[1]))
    expect(Object.keys(dark).sort()).toEqual([...declared].sort())
  })

  it('lets dark mode fall back to the light value for colours it does not restate', () => {
    const sample = ':root, .light {\n  --look-paper: #ffffff;\n  --look-link: #eb6400;\n}\n\n.dark {\n  --look-paper: #111317;\n}\n'
    expect(readLookTokens(sample, 'dark')).toEqual({ paper: '#111317', link: '#eb6400' })
  })
})

describe('the logo colours', () => {
  it('are the same in both modes', () => {
    expect(light.marker).toBe('#fffc44')
    expect(dark.marker).toBe('#fffc44')
    expect(light.link).toBe('#eb6400')
    expect(dark.link).toBe('#eb6400')
  })
})
