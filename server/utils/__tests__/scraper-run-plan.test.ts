import { describe, it, expect } from 'vitest'
import { onSchedule, orderForRun, runWithinLimit } from '../scraper-run-plan'

const job = (name: string, isPublic: boolean, lastRunAt: string | null) => ({ name, isPublic, lastRunAt: lastRunAt ? new Date(lastRunAt) : null })

describe('orderForRun', () => {
  it('puts every scraper in a public region before any in a hidden one', () => {
    const ordered = orderForRun([
      job('Brooklyn room', false, null),
      job('Iron Horse', true, '2026-12-23T09:00:00Z'),
      job('Boston room', false, '2026-12-01T09:00:00Z'),
      job('The Drake', true, '2026-12-22T09:00:00Z'),
    ])
    expect(ordered.map(j => j.isPublic)).toEqual([true, true, false, false])
  })

  it('within a group takes one never run first, then the longest since its last run', () => {
    const ordered = orderForRun([
      job('Ran this morning', true, '2026-12-23T09:00:00Z'),
      job('Never run', true, null),
      job('Ran yesterday', true, '2026-12-22T09:00:00Z'),
    ])
    expect(ordered.map(j => j.name)).toEqual(['Never run', 'Ran yesterday', 'Ran this morning'])
  })

  it('leaves the list it was given as it was', () => {
    const jobs = [job('B', false, null), job('A', true, null)]
    orderForRun(jobs)
    expect(jobs.map(j => j.name)).toEqual(['B', 'A'])
  })
})

describe('runWithinLimit', () => {
  /** Each job takes ten minutes on a clock the test controls */
  const clock = () => {
    let now = 0
    const ran: string[] = []
    const run = async (j: { name: string }) => {
      ran.push(j.name)
      now += 10 * 60_000
    }
    return { run, ran, now: () => now }
  }

  it('runs everything when there is time', async () => {
    const { run, ran, now } = clock()
    const skipped = await runWithinLimit([job('A', true, null), job('B', false, null)], run, { startedAt: 0, limitMs: 45 * 60_000, now })
    expect(ran).toEqual(['A', 'B'])
    expect(skipped).toEqual([])
  })

  it('stops starting scrapers once the time is used, and says which were left', async () => {
    const { run, ran, now } = clock()
    const jobs = ['A', 'B', 'C', 'D', 'E', 'F'].map(n => job(n, true, null))
    const skipped = await runWithinLimit(jobs, run, { startedAt: 0, limitMs: 45 * 60_000, now })
    // Started at 0, 10, 20, 30 and 40 minutes; at 50 the limit has passed
    expect(ran).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(skipped.map(j => j.name)).toEqual(['F'])
  })

  it('lets a failure the job did not handle end the run, so it is reported', async () => {
    const run = async () => {
      throw new Error('database gone')
    }
    await expect(runWithinLimit([job('A', true, null), job('B', true, null)], run, { startedAt: 0, limitMs: 1000, now: () => 0 }))
      .rejects.toThrow('database gone')
  })
})

describe('onSchedule', () => {
  it('leaves out scrapers that are switched off', () => {
    const on = { config: { name: 'Iron Horse', enabled: true } }
    const off = { config: { name: 'Royale', enabled: false } }
    expect(onSchedule([on, off])).toEqual([on])
  })
})
