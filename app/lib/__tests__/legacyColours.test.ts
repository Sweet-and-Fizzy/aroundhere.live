import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { countLegacyColourClasses } from '../legacyColours'

// The old look hard-coded Tailwind's palette (text-gray-900, bg-blue-600, bg-white)
// all over the pages. The new look uses named colours (text-ink, bg-paper) that
// follow light and dark, and nothing is left of the old ones.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path)
    return /\.(vue|ts)$/.test(entry.name) ? [path] : []
  })
}

describe('countLegacyColourClasses', () => {
  it('counts hard-coded palette classes', () => {
    expect(countLegacyColourClasses('<p class="text-gray-900 bg-white hover:bg-blue-50">')).toBe(3)
  })

  it('ignores the named colours of the new look', () => {
    expect(countLegacyColourClasses('<p class="text-ink bg-paper border-line text-mute bg-marker">')).toBe(0)
  })

  it('ignores classes that are not colours', () => {
    expect(countLegacyColourClasses('<p class="text-sm border-2 bg-cover ring-inset">')).toBe(0)
  })
})

describe('old colour classes left in the app', () => {
  it('are none', () => {
    const total = sourceFiles(resolve(process.cwd(), 'app'))
      .reduce((sum, file) => sum + countLegacyColourClasses(readFileSync(file, 'utf8')), 0)

    expect(total, 'new code should use the named colours in app/assets/css/look.css').toBe(0)
  })
})
