import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// A plain <button> inside a form submits it. Choosing the venue last used to
// send the event off before the person had pressed Submit.
describe('buttons inside the submit an event form', () => {
  it.each([
    'app/pages/events/submit.vue',
    'app/components/VenueAutocomplete.vue',
    'app/components/ArtistSearchInput.vue',
  ])('%s has none that submit by accident', (file) => {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8')
    const buttons = source.match(/<button\b[^>]*>/g) ?? []
    expect(buttons.filter(b => !b.includes('type="button"'))).toEqual([])
  })
})
