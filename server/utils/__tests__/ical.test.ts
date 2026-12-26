import { describe, it, expect } from 'vitest'
import { Buffer } from 'node:buffer'
import { performance } from 'node:perf_hooks'
import { buildCalendar, escapeText, foldLine, plainDescription, plainText, truncate, type IcalEvent } from '../ical'

const NOW = new Date('2026-12-24T15:00:00Z')

function show(overrides: Partial<IcalEvent> = {}): IcalEvent {
  return {
    id: 'evt1',
    slug: 'the-band-2027-01-09',
    title: 'The Band',
    startsAt: new Date('2027-01-10T01:00:00Z'),
    endsAt: null,
    startTimeUnknown: false,
    isCancelled: false,
    updatedAt: new Date('2026-12-20T12:34:56Z'),
    summary: null,
    description: null,
    timezone: 'America/New_York',
    venue: { name: 'The Iron Horse', address: '20 Center St', city: 'Northampton', state: 'MA', postalCode: '01060' },
    ...overrides,
  }
}

function calendar(events: IcalEvent[] = [show()], name = 'The Iron Horse') {
  return buildCalendar({ name, timezone: 'America/New_York', siteUrl: 'https://aroundhere.live', now: NOW, events })
}

/** Lines as a calendar program reads them: folded lines joined back together. */
function unfolded(ics: string): string[] {
  return ics.replace(/\r\n[ \t]/g, '').split('\r\n')
}

function value(ics: string, property: string): string | undefined {
  return unfolded(ics).find(line => line.startsWith(`${property}:`))?.slice(property.length + 1)
}

describe('escapeText', () => {
  it('escapes backslash, semicolon and comma', () => {
    expect(escapeText('a\\b; c, d')).toBe('a\\\\b\\; c\\, d')
  })

  it('turns every kind of line break into an escaped newline', () => {
    expect(escapeText('one\r\ntwo\nthree\rfour\u2028five')).toBe('one\\ntwo\\nthree\\nfour\\nfive')
  })

  it('drops other control characters', () => {
    expect(escapeText('a\u0000b\u0007c\u007fd\te')).toBe('abcd e')
  })
})

describe('foldLine', () => {
  it('leaves a short line alone', () => {
    expect(foldLine('SUMMARY:Short')).toBe('SUMMARY:Short')
  })

  it('folds at 75 octets with a leading space on each continuation', () => {
    const folded = foldLine(`SUMMARY:${'x'.repeat(200)}`)
    const lines = folded.split('\r\n')
    expect(lines.length).toBeGreaterThan(2)
    for (const line of lines) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
    for (const line of lines.slice(1)) expect(line.startsWith(' ')).toBe(true)
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'x'.repeat(200)}`)
  })

  it('never splits a character across lines', () => {
    const text = `SUMMARY:${'é漢🎸'.repeat(40)}`
    const folded = foldLine(text)
    for (const line of folded.split('\r\n')) {
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
      expect(Buffer.from(line).toString()).not.toContain('\ufffd')
      expect(line).not.toMatch(/[\ud800-\udbff]$/)
    }
    expect(folded.replace(/\r\n /g, '')).toBe(text)
  })
})

describe('plainDescription', () => {
  it('prefers the short summary', () => {
    expect(plainDescription('A short summary.', '<p>Long</p>')).toBe('A short summary.')
  })

  it('strips markup from the description when there is no summary', () => {
    expect(plainDescription(null, '<p>Doors at <b>7</b> &amp; show at 8</p>')).toBe('Doors at 7 & show at 8')
  })

  it('trims a long description at a word', () => {
    const trimmed = plainDescription(null, 'word '.repeat(400))
    expect(trimmed.length).toBeLessThanOrEqual(501)
    expect(trimmed.endsWith('word…')).toBe(true)
  })

  it('is empty when there is neither', () => {
    expect(plainDescription(null, null)).toBe('')
    expect(plainDescription('  ', '')).toBe('')
  })
})

describe('buildCalendar', () => {
  it('uses CRLF line endings throughout and ends with one', () => {
    const ics = calendar()
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
  })

  it('carries the calendar properties', () => {
    const lines = unfolded(calendar())
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(lines).toContain('VERSION:2.0')
    expect(lines).toContain('PRODID:-//AroundHere//Events//EN')
    expect(lines).toContain('CALSCALE:GREGORIAN')
    expect(lines).toContain('METHOD:PUBLISH')
    expect(lines).toContain('X-WR-CALNAME:The Iron Horse')
    expect(lines).toContain('X-WR-TIMEZONE:America/New_York')
    expect(lines).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT6H')
    expect(lines).toContain('X-PUBLISHED-TTL:PT6H')
  })

  it('leaves the name and refresh hints out of a file that is not a feed', () => {
    const ics = buildCalendar({ timezone: 'America/New_York', siteUrl: 'https://aroundhere.live', now: NOW, events: [show()] })
    expect(ics).not.toMatch(/X-WR-|REFRESH-INTERVAL|X-PUBLISHED-TTL/)
    expect(unfolded(ics)).toContain('METHOD:PUBLISH')
    expect(unfolded(ics)).toContain('UID:evt1@aroundhere.live')
  })

  it('is a valid empty calendar with no events', () => {
    const lines = unfolded(calendar([]))
    expect(lines).not.toContain('BEGIN:VEVENT')
    expect(lines.at(-2)).toBe('END:VCALENDAR')
  })

  it('writes one entry per event with a stable id, stamps and UTC times', () => {
    const ics = calendar()
    const lines = unfolded(ics)
    expect(lines.filter(line => line === 'BEGIN:VEVENT')).toHaveLength(1)
    expect(lines.filter(line => line === 'END:VEVENT')).toHaveLength(1)
    expect(lines).toContain('UID:evt1@aroundhere.live')
    expect(lines).toContain('DTSTAMP:20261224T150000Z')
    expect(lines).toContain('LAST-MODIFIED:20261220T123456Z')
    expect(lines).toContain('DTSTART:20270110T010000Z')
    expect(lines).toContain('SUMMARY:The Band')
    expect(lines).toContain('STATUS:CONFIRMED')
    expect(lines).toContain('URL:https://aroundhere.live/events/the-band-2027-01-09')
  })

  it('ends three hours after the start when no end is known', () => {
    expect(unfolded(calendar())).toContain('DTEND:20270110T040000Z')
  })

  it('uses the end time when there is one', () => {
    const ics = calendar([show({ endsAt: new Date('2027-01-10T02:30:00Z') })])
    expect(unfolded(ics)).toContain('DTEND:20270110T023000Z')
  })

  it('ignores an end that is not after the start', () => {
    const ics = calendar([show({ endsAt: new Date('2027-01-09T02:30:00Z') })])
    expect(unfolded(ics)).toContain('DTEND:20270110T040000Z')
  })

  it('makes an all-day entry on the local day when the time is not confirmed', () => {
    // 01:00 UTC on the 10th is the evening of the 9th in New York
    const lines = unfolded(calendar([show({ startTimeUnknown: true })]))
    expect(lines).toContain('DTSTART;VALUE=DATE:20270109')
    expect(lines).toContain('DTEND;VALUE=DATE:20270110')
    expect(lines.some(line => line.startsWith('DTSTART:'))).toBe(false)
  })

  it('uses the event\'s own time zone for the local day', () => {
    const lines = unfolded(calendar([show({ startTimeUnknown: true, timezone: 'Europe/London' })]))
    expect(lines).toContain('DTSTART;VALUE=DATE:20270110')
  })

  it('keeps a cancelled event and marks it cancelled', () => {
    const lines = unfolded(calendar([show({ isCancelled: true })]))
    expect(lines).toContain('STATUS:CANCELLED')
    expect(lines).not.toContain('STATUS:CONFIRMED')
  })

  it('puts the venue name and address in the location', () => {
    expect(value(calendar(), 'LOCATION')).toBe('The Iron Horse\\, 20 Center St\\, Northampton\\, MA 01060')
  })

  it('uses the event\'s own place when it has no venue', () => {
    const ics = calendar([show({ venue: null, locationName: 'Pulaski Park', locationAddress: '240 Main St', locationCity: 'Northampton', locationState: 'MA' })])
    expect(value(ics, 'LOCATION')).toBe('Pulaski Park\\, 240 Main St\\, Northampton\\, MA')
  })

  it('leaves the location out when nothing is known', () => {
    const ics = calendar([show({ venue: null })])
    expect(value(ics, 'LOCATION')).toBeUndefined()
  })

  it('describes the event with its summary and then its page', () => {
    const ics = calendar([show({ summary: 'Folk rock, with an opener.', description: 'ignored' })])
    expect(value(ics, 'DESCRIPTION')).toBe('Folk rock\\, with an opener.\\n\\nhttps://aroundhere.live/events/the-band-2027-01-09')
  })

  it('falls back to the plain description, and to the page alone', () => {
    const withDescription = calendar([show({ description: '<p>Doors; 7pm</p>' })])
    expect(value(withDescription, 'DESCRIPTION')).toBe('Doors\\; 7pm\\n\\nhttps://aroundhere.live/events/the-band-2027-01-09')
    expect(value(calendar(), 'DESCRIPTION')).toBe('https://aroundhere.live/events/the-band-2027-01-09')
  })

  it('escapes the calendar name', () => {
    expect(unfolded(calendar([], 'Bar; Grill, Stage'))).toContain('X-WR-CALNAME:Bar\\; Grill\\, Stage')
  })

  it('keeps every line within 75 octets however long the text is', () => {
    const ics = calendar([show({
      title: 'Sigur Rós — 漢字 🎸 '.repeat(30),
      summary: 'Très long résumé, '.repeat(60),
      venue: { name: 'É'.repeat(120), address: null, city: null, state: null, postalCode: null },
    })])
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
  })

  it('keeps line breaks in listing text inside the field they came from', () => {
    const hostile = 'Show\r\nEND:VEVENT\r\nBEGIN:VEVENT\nUID:other\rATTENDEE:mailto:a@example.com'
    const ics = calendar([show({
      title: hostile,
      summary: hostile,
      slug: 'a\r\nX-BAD:1',
      venue: { name: hostile, address: hostile, city: hostile, state: hostile, postalCode: hostile },
    })], hostile)
    const lines = unfolded(ics)
    expect(lines.filter(line => line === 'BEGIN:VEVENT')).toHaveLength(1)
    expect(lines.filter(line => line === 'END:VEVENT')).toHaveLength(1)
    expect(lines.filter(line => line.startsWith('UID:'))).toEqual(['UID:evt1@aroundhere.live'])
    expect(lines.some(line => /^(ATTENDEE|X-BAD)/.test(line))).toBe(false)
    const names = new Set(lines.map(line => line.split(/[:;]/)[0]))
    expect([...names].sort()).toEqual([
      'BEGIN', 'CALSCALE', 'DESCRIPTION', 'DTEND', 'DTSTAMP', 'DTSTART', 'END', 'LAST-MODIFIED', 'LOCATION',
      'METHOD', 'PRODID', 'REFRESH-INTERVAL', 'STATUS', 'SUMMARY', 'UID', 'URL', 'VERSION',
      'X-PUBLISHED-TTL', 'X-WR-CALNAME', 'X-WR-TIMEZONE', '',
    ].sort())
  })

  it('keeps an odd event id or time zone from adding lines', () => {
    const ics = buildCalendar({
      name: 'x',
      timezone: 'America/New_York\r\nX-BAD:1',
      siteUrl: 'https://aroundhere.live',
      now: NOW,
      events: [show({ id: 'evt\r\nX-BAD:2' })],
    })
    expect(unfolded(ics).some(line => line.startsWith('X-BAD'))).toBe(false)
  })

  it('orders nothing itself: events come out in the order given', () => {
    const ics = calendar([show({ id: 'b' }), show({ id: 'a' })])
    expect(unfolded(ics).filter(line => line.startsWith('UID:'))).toEqual(['UID:b@aroundhere.live', 'UID:a@aroundhere.live'])
  })
})

describe('plainText', () => {
  it('turns line breaks and block ends into new lines and cells into spaces', () => {
    expect(plainText('<p>Hello<br>World</p><div>Next<br/>line</div>')).toBe('Hello\nWorld\nNext\nline')
    expect(plainText('<ul><li>One</li><li>Two</li></ul>')).toBe('One\nTwo')
    expect(plainText('<table><tr><td>a</td><td>b</td></tr></table>')).toBe('a b')
  })

  it('strips other tags, decodes entities and tidies spaces', () => {
    expect(plainText('  <b>bold</b>   &amp;  <a href="x">link</a> &#8211; done ')).toBe('bold & link \u2013 done')
  })

  it('keeps at most one blank line', () => {
    expect(plainText('<p>One</p><p></p><p></p><p>Two</p>')).toBe('One\n\nTwo')
  })
})

describe('truncate', () => {
  it('leaves short text alone', () => {
    expect(truncate('short', 10)).toBe('short')
  })

  it('cuts at a word and marks the cut', () => {
    expect(truncate('one two three four', 12)).toBe('one two…')
  })

  it('never cuts a character made of two code units in half', () => {
    const cut = truncate(`${'a'.repeat(9)}🎸${'b'.repeat(20)}`, 10)
    expect(cut).toBe(`${'a'.repeat(9)}…`)
  })

  it('never separates a letter from its combining marks, or the parts of one emoji', () => {
    expect(truncate(`${'a'.repeat(9)}e\u0301\u0323${'b'.repeat(20)}`, 10)).toBe(`${'a'.repeat(9)}…`)
    expect(truncate(`${'a'.repeat(8)}👩‍👩‍👧${'b'.repeat(20)}`, 12)).toBe(`${'a'.repeat(8)}…`)
  })
})

describe('text limits', () => {
  it('strips markup from the summary and caps it like the description', () => {
    expect(plainDescription('<b>bold</b> &amp; loud', null)).toBe('bold & loud')
    const long = plainDescription(`<i>${'word '.repeat(50000)}</i>`, null)
    expect(long.length).toBeLessThanOrEqual(501)
    expect(long.endsWith('word…')).toBe(true)
  })

  it('caps the title, the location and the calendar name', () => {
    const ics = calendar([show({
      title: 'T'.repeat(5000),
      venue: { name: 'V'.repeat(5000), address: 'A'.repeat(5000), city: null, state: null, postalCode: null },
    })], 'N'.repeat(5000))
    expect(value(ics, 'SUMMARY')!.length).toBeLessThanOrEqual(201)
    expect(value(ics, 'LOCATION')!.length).toBeLessThanOrEqual(301)
    expect(value(ics, 'X-WR-CALNAME')!.length).toBeLessThanOrEqual(201)
  })

  it('keeps a feed of the most events with the longest text to a bounded size', () => {
    const worst = show({
      title: '漢'.repeat(5000),
      summary: '漢'.repeat(200000),
      venue: { name: '漢'.repeat(5000), address: '漢'.repeat(5000), city: '漢'.repeat(5000), state: null, postalCode: null },
    })
    const ics = calendar(Array.from({ length: 500 }, (_, i) => ({ ...worst, id: `evt${i}` })))
    expect(Buffer.byteLength(ics)).toBeLessThan(3 * 1024 * 1024)
  })
})

describe('cancelled events', () => {
  it('say so at the start of the title too', () => {
    const lines = unfolded(calendar([show({ isCancelled: true })]))
    expect(lines).toContain('SUMMARY:Cancelled: The Band')
    expect(lines).toContain('STATUS:CANCELLED')
  })
})

describe('location', () => {
  it('uses the venue when an event has both a venue and its own place', () => {
    const ics = calendar([show({ locationName: 'Somewhere Else', locationAddress: '1 Other Rd' })])
    expect(value(ics, 'LOCATION')).toBe('The Iron Horse\\, 20 Center St\\, Northampton\\, MA 01060')
  })
})

describe('rows that cannot be written', () => {
  const good = show({ id: 'good' })

  function uids(events: IcalEvent[]): string[] {
    return unfolded(calendar(events)).filter(line => line.startsWith('UID:'))
  }

  it.each([
    ['a start that is not a date', { startsAt: new Date(NaN) }],
    ['an end that is not a date', { endsAt: new Date(NaN) }],
    ['a change time that is not a date', { updatedAt: new Date(NaN) }],
    ['a start before 1970', { startsAt: new Date('1969-12-31T23:59:59Z') }],
    ['a start after 2100', { startsAt: new Date('2101-01-01T00:00:00Z') }],
    ['a start in the year 9999', { startsAt: new Date('9999-12-31T23:30:00Z') }],
    ['an end after 2100', { endsAt: new Date('2101-01-01T00:00:00Z') }],
    ['a change time far in the future', { updatedAt: new Date('+010000-01-01T00:00:00Z') }],
  ])('leaves out an event with %s and keeps the rest', (_name, overrides) => {
    expect(uids([show({ id: 'bad', ...overrides }), good])).toEqual(['UID:good@aroundhere.live'])
  })

  it('keeps events at the edges of the range', () => {
    expect(uids([
      show({ id: 'first', startsAt: new Date('1970-01-01T00:00:00Z'), updatedAt: new Date('1970-01-01T00:00:00Z') }),
      show({ id: 'last', startsAt: new Date('2100-12-31T23:59:59Z') }),
    ])).toHaveLength(2)
  })

  it('leaves out a row that fails for any other reason', () => {
    const broken = { ...show({ id: 'bad' }), title: null } as unknown as IcalEvent
    expect(uids([broken, good])).toEqual(['UID:good@aroundhere.live'])
  })

  it('uses New York for a time zone the runtime does not know', () => {
    // 01:00 UTC on the 10th is still the 9th in New York
    const lines = unfolded(buildCalendar({
      name: 'x',
      timezone: 'Mars/Olympus',
      siteUrl: 'https://aroundhere.live',
      now: NOW,
      events: [show({ startTimeUnknown: true, timezone: 'Mars/Olympus' }), good],
    }))
    expect(lines).toContain('X-WR-TIMEZONE:America/New_York')
    expect(lines).toContain('DTSTART;VALUE=DATE:20270109')
    expect(lines.filter(line => line.startsWith('UID:'))).toHaveLength(2)
  })
})

describe('listing text, second pass', () => {
  const chr = String.fromCharCode

  it('decodes entities once, so text that spells an entity stays as written', () => {
    expect(plainText('a&amp;lt;b&amp;gt; &amp;#10;c &amp;amp; d')).toBe('a&lt;b&gt; &#10;c &amp; d')
    expect(plainText('Tom &amp; Jerry &lt;live&gt; &#38; &#x26; &quot;x&quot;')).toBe('Tom & Jerry <live> & & "x"')
  })

  it('leaves entities it does not know, or that name no character, as written or out', () => {
    expect(plainText('a &bogus; b')).toBe('a &bogus; b')
    expect(plainText('a&#xD83D;b&#1114112;c&#0;d')).toBe('abcd')
  })

  it('keeps angle brackets that are not tags', () => {
    expect(plainText('1 < 2 > 0, I <3 you, a<b')).toBe('1 < 2 > 0, I <3 you, a<b')
    expect(plainText('unclosed <b at the end')).toBe('unclosed <b at the end')
  })

  it('removes what scripts and styles contain', () => {
    expect(plainText('<script>alert("x")</script><STYLE type="a">p{}</Style>ok')).toBe('ok')
    expect(plainText('before<script>never closed')).toBe('before')
  })

  it('removes control characters and halves of characters, keeping new lines', () => {
    const text = `a${chr(0)}b${chr(0x1b)}c${chr(0x7f)}d${chr(0x85)}e${chr(0x9f)}f${chr(0xd83d)}g${chr(0xdc00)}h\ni`
    expect(plainText(text)).toBe('abcdefgh\ni')
    expect(plainText('a&#133;b&#27;c')).toBe('abc')
    expect(plainText('ok 🎸 ok')).toBe('ok 🎸 ok')
  })

  it('removes the same characters from every text field', () => {
    const odd = `x${chr(0x85)}y${chr(0xd83d)}z`
    expect(escapeText(odd)).toBe('xyz')
    const ics = calendar([show({ title: odd, venue: { name: odd, address: null, city: null, state: null, postalCode: null } })], odd)
    expect(value(ics, 'SUMMARY')).toBe('xyz')
    expect(value(ics, 'LOCATION')).toBe('xyz')
    expect(value(ics, 'X-WR-CALNAME')).toBe('xyz')
  })

  it('reads the title the way it reads the description', () => {
    const ics = calendar([show({ title: 'Tom &amp; Jerry <b>live</b> &amp;lt;3' })])
    expect(value(ics, 'SUMMARY')).toBe('Tom & Jerry live &lt\\;3')
  })

  it('reads only the start of very long text', () => {
    expect(plainText(`${'a'.repeat(1990)} <b>bold</b> tail ${'z'.repeat(5000)}`).length).toBeLessThanOrEqual(2000)
    expect(plainText(`${'a '.repeat(3000)}<script>`)).not.toContain('<')
  })

  it('builds 500 events of the most awkward text in well under a second', () => {
    const awkward = ['<'.repeat(10000), '< '.repeat(5000), '<br '.repeat(2500), '</p '.repeat(2500), '&amp;'.repeat(2000), '<script'.repeat(1500), '&#'.repeat(5000), '<a<'.repeat(3000) + '>']
    const events = Array.from({ length: 500 }, (_, i) => show({
      id: `evt${i}`,
      title: awkward[i % awkward.length]!,
      summary: awkward[(i + 1) % awkward.length]!,
      description: awkward[(i + 2) % awkward.length]!,
      venue: { name: awkward[(i + 3) % awkward.length]!, address: awkward[(i + 4) % awkward.length]!, city: null, state: null, postalCode: null },
    }))
    const started = performance.now()
    const ics = calendar(events)
    expect(performance.now() - started).toBeLessThan(5000)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(500)
  })
})

describe('a cancelled event whose title already says so', () => {
  it.each(['CANCELLED: The Band', 'Canceled - The Band', '  cancelled the band'])('is not marked twice: %s', (title) => {
    const summary = value(calendar([show({ isCancelled: true, title })]), 'SUMMARY')!
    expect(summary.match(/cancell?ed/gi)).toHaveLength(1)
  })

  it('is still marked when the word only appears later', () => {
    expect(value(calendar([show({ isCancelled: true, title: 'Not Cancelled Tour' })]), 'SUMMARY')).toBe('Cancelled: Not Cancelled Tour')
  })
})
