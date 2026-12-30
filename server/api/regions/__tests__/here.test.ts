import { describe, expect, it, vi } from 'vitest'

const areaNearVisitor = vi.fn(async () => ({ located: true, region: { id: 'b', name: 'Boston', slug: 'boston' } }))
const setHeader = vi.fn()
vi.mock('../../../utils/prisma', () => ({ default: {}, prisma: {} }))
vi.mock('../../../utils/suggest-area', () => ({ areaNearVisitor }))
vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('setHeader', setHeader)
let query: Record<string, unknown> = {}
vi.stubGlobal('getQuery', () => query)

const here = (await import('../here.get')).default as unknown as (event: unknown) => Promise<unknown>

describe('GET /api/regions/here', () => {
  it('gives the area near this visitor, and is never stored for the next one', async () => {
    const event = {}
    expect(await here(event)).toEqual({ located: true, region: { id: 'b', name: 'Boston', slug: 'boston' } })
    expect(setHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
    expect(areaNearVisitor).toHaveBeenLastCalledWith({}, event, undefined)
  })

  it('goes by the event they opened, when one is named', async () => {
    query = { event: 'a-show' }
    await here({})
    expect(areaNearVisitor).toHaveBeenLastCalledWith({}, {}, 'a-show')
    query = { event: ['a-show', 'b'] }
    await here({})
    expect(areaNearVisitor).toHaveBeenLastCalledWith({}, {}, undefined)
  })
})
