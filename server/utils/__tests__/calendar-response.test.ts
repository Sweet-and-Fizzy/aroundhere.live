import { describe, it, expect } from 'vitest'
import type { H3Event } from 'h3'
import { calendarEtag } from '../calendar-feed'
import { sendCalendar } from '../calendar-response'

const FEED = { ics: 'BEGIN:VCALENDAR\r\nDTSTAMP:20261224T150000Z\r\nEND:VCALENDAR\r\n', filename: 'iron-horse.ics' }

function request(headers: Record<string, string> = {}) {
  const sent: Record<string, string> = {}
  const res = { statusCode: 200, setHeader: (name: string, value: string) => { sent[name.toLowerCase()] = value } }
  const event = { node: { req: { headers }, res } } as unknown as H3Event
  return { event, res, sent }
}

describe('sendCalendar', () => {
  it('answers a feed that was not found with a plain 404 nothing may store', () => {
    const { event, res, sent } = request()

    expect(sendCalendar(event, null, 'public')).toBe('Not found')
    expect(res.statusCode).toBe(404)
    expect(sent).toEqual({
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
    })
  })

  it('gives the same not-found answer whichever kind of feed was asked for', () => {
    const a = request()
    const b = request({ 'if-none-match': '*' })
    expect(sendCalendar(a.event, null, 'public')).toBe(sendCalendar(b.event, null, 'private'))
    expect(a.sent).toEqual(b.sent)
    expect(b.res.statusCode).toBe(404)
  })

  it('sends a venue feed as a calendar that may be stored briefly, with its tag', () => {
    const { event, res, sent } = request()

    expect(sendCalendar(event, FEED, 'public')).toBe(FEED.ics)
    expect(res.statusCode).toBe(200)
    expect(sent).toEqual({
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="iron-horse.ics"',
      'cache-control': 'public, max-age=900',
      'x-robots-tag': 'noindex',
      'etag': calendarEtag(FEED.ics),
    })
  })

  it('sends a personal feed as one nothing may store', () => {
    const { event, sent } = request()

    sendCalendar(event, FEED, 'private')

    expect(sent['cache-control']).toBe('private, no-store')
    expect(sent.etag).toBe(calendarEtag(FEED.ics))
  })

  it('answers 304 with no body when the caller already has this calendar', () => {
    const { event, res, sent } = request({ 'if-none-match': calendarEtag(FEED.ics) })

    expect(sendCalendar(event, FEED, 'private')).toBe('')
    expect(res.statusCode).toBe(304)
    expect(sent).toEqual({
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex',
      'etag': calendarEtag(FEED.ics),
    })
  })

  it('sends the calendar again when the caller has an older one', () => {
    const { event, res } = request({ 'if-none-match': '"something-else"' })

    expect(sendCalendar(event, FEED, 'public')).toBe(FEED.ics)
    expect(res.statusCode).toBe(200)
  })
})
