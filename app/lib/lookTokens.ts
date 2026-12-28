// Reads the site's named colours out of look.css and measures contrast between
// them, so the tests can hold the palette to the accessibility target (WCAG 2.2 AA).

export type LookMode = 'light' | 'dark'
export type LookTokens = Record<string, string>

function block(css: string, selector: RegExp): string {
  const match = selector.exec(css)
  if (!match) return ''
  const start = css.indexOf('{', match.index)
  const end = css.indexOf('}', start)
  return start === -1 || end === -1 ? '' : css.slice(start + 1, end)
}

function declarations(body: string): LookTokens {
  const tokens: LookTokens = {}
  for (const found of body.matchAll(/--look-([a-z-]+)\s*:\s*(#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?)\s*;/g)) {
    tokens[found[1]!] = found[2]!.toLowerCase()
  }
  return tokens
}

// Dark mode only restates the colours that change, so it starts from the light set.
export function readLookTokens(css: string, mode: LookMode): LookTokens {
  const light = declarations(block(css, /:root\s*,\s*\.light\s*\{/))
  if (mode === 'light') return light
  return { ...light, ...declarations(block(css, /(^|\n)\.dark\s*\{/)) }
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
}

export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter! + 0.05) / (darker! + 0.05)
}
