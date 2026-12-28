import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const css = readFileSync(join(root, 'app/assets/css/look.css'), 'utf8')
const config = readFileSync(join(root, 'nuxt.config.ts'), 'utf8')

const block = (selector: string) => css.split(`\n${selector} {`)[1]?.split('}')[0] ?? ''

describe('light and dark', () => {
  it('are both declared as ours, so Safari does not recolour the light look for a dark phone', () => {
    // "light" alone does not stop it
    expect(block(':root, .light')).toMatch(/color-scheme: only light;/)
    expect(block('.dark')).toMatch(/color-scheme: dark;/)
    // The component library gives body a plain "light" of its own
    expect(block('body')).toMatch(/color-scheme: inherit;/)
  })

  it('do not start from the "light" the old site saved on every device', () => {
    const mode = config.match(/colorMode: \{([\s\S]*?)\n {2}\}/)?.[1] ?? ''
    expect(mode).toMatch(/preference: 'system'/)
    const key = mode.match(/storageKey: '([^']+)'/)?.[1]
    expect(key).toBeTruthy()
    expect(key).not.toBe('nuxt-color-mode')
  })
})
