import { getRequestHeader, setResponseHeaders, setResponseStatus, type H3Event } from 'h3'
import { calendarEtag, calendarHeaders, etagMatches, type CalendarFile } from './calendar-feed'

/**
 * Answer a feed request. A feed that was not found gets one plain answer,
 * the same whatever the reason. A caller that already holds this calendar
 * (If-None-Match) is told so instead of being sent it again.
 */
export function sendCalendar(event: H3Event, feed: CalendarFile | null, audience: 'public' | 'private'): string {
  if (!feed) {
    setResponseStatus(event, 404)
    setResponseHeaders(event, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    })
    return 'Not found'
  }

  const etag = calendarEtag(feed.ics)
  const headers = calendarHeaders(feed.filename, audience)

  if (etagMatches(getRequestHeader(event, 'if-none-match'), etag)) {
    setResponseStatus(event, 304)
    setResponseHeaders(event, {
      'Cache-Control': headers['Cache-Control']!,
      'X-Robots-Tag': headers['X-Robots-Tag']!,
      'ETag': etag,
    })
    return ''
  }

  setResponseHeaders(event, { ...headers, ETag: etag })
  return feed.ics
}
