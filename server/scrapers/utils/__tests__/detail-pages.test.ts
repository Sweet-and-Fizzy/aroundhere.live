import { describe, expect, it, vi } from 'vitest'
import { detailPages } from '../detail-pages'

const SITE = 'https://www.room.test/events'
const page = (n: number) => `https://room.test/e/${n}`

describe('reading a list\'s own pages', () => {
  it('reads them from the same site, with or without www', async () => {
    const read = detailPages(SITE, { fetchPage: async url => `page ${url}` })
    expect(await read(page(1))).toBe('page https://room.test/e/1')
  })

  it.each(['http://169.254.169.254/event/latest', 'http://127.0.0.1:6379/x', 'https://room.test.evil.example/e/1', 'file:///etc/passwd', 'not an address'])('does not ask another address: %s', async (url) => {
    const fetchPage = vi.fn(async () => '')
    await expect(detailPages(SITE, { fetchPage })(url)).rejects.toThrow('another site')
    expect(fetchPage).not.toHaveBeenCalled()
  })

  it('stops asking when time is up', async () => {
    let now = 0
    const fetchPage = vi.fn(async () => { now += 90_000; return 'page' })
    const read = detailPages(SITE, { fetchPage, clock: () => now })
    for (let n = 0; n < 3; n++) await read(page(n))
    await expect(read(page(4))).rejects.toThrow('No time left')
    expect(fetchPage).toHaveBeenCalledTimes(3)
  })

  it('stops asking a site that refuses, or fails several times in a row', async () => {
    const refused = vi.fn(async () => { throw new Error('HTTP 429 Too Many Requests from x') })
    const read = detailPages(SITE, { fetchPage: refused })
    for (let n = 0; n < 3; n++) await expect(read(page(n))).rejects.toThrow()
    expect(refused).toHaveBeenCalledTimes(1)

    const broken = vi.fn(async () => { throw new Error('HTTP 503 from x') })
    const again = detailPages(SITE, { fetchPage: broken })
    for (let n = 0; n < 9; n++) await expect(again(page(n))).rejects.toThrow()
    expect(broken).toHaveBeenCalledTimes(4)
  })

  it('carries on after a failure here and there', async () => {
    const fetchPage = vi.fn(async (url: string) => { if (/[13579]$/.test(url)) throw new Error('HTTP 500 from x'); return 'page' })
    const read = detailPages(SITE, { fetchPage })
    for (let n = 0; n < 10; n++) await read(page(n)).catch(() => undefined)
    expect(fetchPage).toHaveBeenCalledTimes(10)
  })
})
