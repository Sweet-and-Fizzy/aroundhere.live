import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

// The site is called AroundHere.live wherever its name is read. Not covered:
// names for other programs to read (a calendar file's PRODID, the scrapers' and
// MusicBrainz user agents), and the sender's name on emails, where the full stop
// has to be tried with a real send first.
const NOT_READ = /PRODID|AroundHere(Bot)?\/1\.0|emailFrom/
describe('the name of the site', () => {
  it('is written AroundHere.live everywhere', () => {
    const lines = execFileSync('git', ['grep', '-nIE', 'AroundHere', '--', 'app', 'server', 'shared', 'nuxt.config.ts', ':!*.test.ts', ':!app/lib/logo.ts'], { encoding: 'utf8' })
    const other = lines.trim().split('\n').filter(line => /AroundHere(?!\.live)/.test(line) && !NOT_READ.test(line))
    expect(other).toEqual([])
  })
})
