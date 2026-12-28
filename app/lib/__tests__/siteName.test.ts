import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The site is called AroundHere.live wherever its name is read. Not covered:
// names for other programs to read (a calendar file's PRODID, the scrapers' and
// MusicBrainz user agents).
const NOT_READ = /PRODID|AroundHere(Bot)?\/1\.0/
describe('the name of the site', () => {
  it('is written AroundHere.live everywhere', () => {
    const lines = execFileSync('git', ['grep', '-nIE', 'AroundHere', '--', 'app', 'server', 'shared', 'nuxt.config.ts', ':!*.test.ts', ':!app/lib/logo.ts'], { encoding: 'utf8' })
    const other = lines.trim().split('\n').filter(line => /AroundHere(?!\.live)/.test(line) && !NOT_READ.test(line))
    expect(other).toEqual([])
  })
})

describe('the sender of the emails', () => {
  it.each(['nuxt.config.ts', 'server/utils/email.ts'])('has its name in quotes in %s, which a full stop in a name needs', (file) => {
    expect(readFileSync(file, 'utf8')).toContain('\'"AroundHere.live" <whatsup@aroundhere.live>\'')
  })
})
