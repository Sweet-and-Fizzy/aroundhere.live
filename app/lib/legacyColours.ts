// Counts hard-coded Tailwind palette classes (a grey text shade, a white background) in a piece of source.
// Used by a test that keeps the old look's hard-coded colours from creeping back
// while the pages move to the named colours in app/assets/css/look.css.

const PROPERTIES = 'text|bg|border|ring|divide|from|to|via|placeholder|outline|fill|stroke|decoration|accent|shadow'
const PALETTE = 'gray|zinc|slate|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|primary'

const LEGACY = new RegExp(`(?<![\\w-])(?:${PROPERTIES})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?![\\w-])`, 'g')

export function countLegacyColourClasses(source: string): number {
  return source.match(LEGACY)?.length ?? 0
}

const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/g
const STYLE_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(|(?<![\w-])(?:white|black)(?![\w-])/g

// Counts hex colours, colour functions and white or black written into a component's style blocks, which the
// class count above can't see.
export function countStyleColours(source: string): number {
  let count = 0
  for (const [, css] of source.matchAll(STYLE_BLOCK)) {
    count += css?.replace(/\/\*[\s\S]*?\*\//g, '').match(STYLE_COLOUR)?.length ?? 0
  }
  return count
}
