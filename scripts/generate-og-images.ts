// Draws the pictures shown when a page is shared, into public/.
//   npx tsx scripts/generate-og-images.ts
// Apps keep a shared picture for a long time by its address, so after changing
// one, raise the ?v= number where the pages name it.
import { chromium } from 'playwright'
import { fileURLToPath } from 'url'

const PICTURES = [
  { file: 'og-image.png', word: 'Events', line: 'Music, comedy, theater and more, listed by day.' },
  { file: 'og-image-venues.png', word: 'Venues', line: 'Bars, clubs, theaters and concert halls, and what’s coming up at each.' },
  { file: 'og-image-playlist.png', word: 'Playlist', line: 'Songs by artists with shows coming up nearby.' },
]

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 })
  await page.goto(`file://${at('generate-og-image.html')}`)
  for (const { file, word, line } of PICTURES) {
    await page.evaluate(async ([word, line]) => {
      document.getElementById('word')!.textContent = word!
      document.getElementById('line')!.textContent = line!
      const faces = await document.fonts.load('800 100px "Bricolage Grotesque"')
      await document.fonts.ready
      if (!faces.length) throw new Error('The site’s typeface did not load')
    }, [word, line])
    await page.screenshot({ path: at(`../public/${file}`) })
    console.log(`Drew public/${file}`)
  }
} finally {
  await browser.close()
}
