import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'

// Artist alerts are ready but held until the redesign is live. To start them,
// take the "#" from the start of the crontab line and set SWITCHED_ON to true.
// What the job sends, and to whom, is in favorite-notifications.test.ts.
const SWITCHED_ON = false

const crontab = readFileSync(resolve(process.cwd(), 'docker/crontab'), 'utf8')
const isJob = (line: string) => line.trim() && !line.startsWith('#')
const HELD = /^#(?=0 9 \* \* \* .*favorite-notifications)/
// The schedule as it will be once switched on
const jobs = crontab.split('\n').map(line => line.replace(HELD, '')).filter(isJob)
const hourOf = (path: string) => {
  const line = jobs.find(job => job.includes(`/api/cron/${path}`))
  if (!line) return null
  const [minute = '', hours = ''] = line.split(/\s+/)
  return Number(hours.split(',')[0]) + Number(minute) / 60
}

describe('favourite-artist alerts schedule', () => {
  it(SWITCHED_ON ? 'is switched on' : 'is held until the redesign is live', () => {
    expect(crontab.split('\n').filter(isJob).some(line => line.includes('favorite-notifications'))).toBe(SWITCHED_ON)
  })

  it('runs once a day, every day', () => {
    const line = jobs.filter(job => job.includes('/api/cron/favorite-notifications'))
    expect(line).toHaveLength(1)
    expect(line[0]!.split(/\s+/).slice(2, 5)).toEqual(['*', '*', '*'])
    expect(line[0]!).toContain('token=$CRON_SECRET')
  })

  it('runs after the morning scrape, so it has that morning\'s new shows', () => {
    expect(hourOf('favorite-notifications')!).toBeGreaterThan(hourOf('scrapers')! + 2)
  })

  it('says in its comment only what is the case', () => {
    const lines = crontab.split('\n')
    const at = lines.findIndex(line => line.includes('/api/cron/favorite-notifications'))
    let from = at
    while (from > 0 && lines[from - 1]!.startsWith('#')) from--
    const comment = lines.slice(from, at).join(' ')
    expect(comment).toContain('9am Eastern')
    expect(comment).toContain('after the 4am scrape normally finishes')
    expect(comment).not.toMatch(/classified|matched/)
  })
})
