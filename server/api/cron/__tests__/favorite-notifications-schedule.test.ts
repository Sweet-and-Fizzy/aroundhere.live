import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'

// The alerts job existed for months without a line in the crontab, so it never
// ran. These pin that it is scheduled. What it sends, and to whom, is in
// favorite-notifications.test.ts.

const crontab = readFileSync(resolve(process.cwd(), 'docker/crontab'), 'utf8')
const jobs = crontab.split('\n').filter(line => line.trim() && !line.startsWith('#'))
const hourOf = (path: string) => {
  const line = jobs.find(job => job.includes(`/api/cron/${path}`))
  if (!line) return null
  const [minute = '', hours = ''] = line.split(/\s+/)
  return Number(hours.split(',')[0]) + Number(minute) / 60
}

describe('favourite-artist alerts schedule', () => {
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
