import { describe, expect, it } from 'vitest'
import { scrapedPreview } from '../scrapedPreview'

describe('scrapedPreview', () => {
  it('shows what the scraper found, with the time where the venues are', () => {
    expect(scrapedPreview({
      title: 'Low Cut Connie',
      startsAt: '2027-01-02T01:00:00.000Z',
      doorsAt: '2027-01-02T00:00:00.000Z',
      coverCharge: '$20',
      ageRestriction: 'TWENTY_ONE_PLUS',
      ticketUrl: 'https://tickets.test/1',
      imageUrl: 'https://pic.test/1.jpg',
      description: 'A night out',
    })).toEqual({
      title: 'Low Cut Connie',
      when: 'Fri, Jan 1, 2027, 8:00 PM, doors 7:00 PM',
      details: '$20, 21+',
      artists: '',
      genres: '',
      description: 'A night out',
      ticketUrl: 'https://tickets.test/1',
      imageUrl: 'https://pic.test/1.jpg',
    })
  })

  it('says what is missing or unreadable, which is what the preview is for', () => {
    expect(scrapedPreview({})).toMatchObject({ title: 'No title', when: 'No date', details: '', ticketUrl: null, imageUrl: null })
    expect(scrapedPreview({ startsAt: 'soon' }).when).toBe('Date not understood: soon')
  })

  it('takes tags out of titles and descriptions, and shortens a long description', () => {
    const shown = scrapedPreview({ title: '<b>Jazz</b> &amp; Blues', description: `<p>${'word '.repeat(100)}</p>` })
    expect(shown.title).toBe('Jazz & Blues')
    expect(shown.description).not.toContain('<')
    expect(shown.description.length).toBeLessThanOrEqual(203)
    expect(shown.description.endsWith('...')).toBe(true)
  })

  it('names artists given as names or as objects', () => {
    expect(scrapedPreview({ artists: ['NRBQ', { name: 'Wes Brown' }, {}, null] }).artists).toBe('NRBQ, Wes Brown')
  })

  it('leaves out addresses that are not web addresses', () => {
    expect(scrapedPreview({ ticketUrl: 'javascript:alert(1)', imageUrl: 'data:text/html,x' })).toMatchObject({ ticketUrl: null, imageUrl: null })
  })

  it('shows a price given as a number, free included', () => {
    expect(scrapedPreview({ coverCharge: 15 }).details).toBe('Price: 15')
    expect(scrapedPreview({ coverCharge: 0 }).details).toBe('Price: 0')
  })

  it('shows an age limit the site would not understand, and says so', () => {
    expect(scrapedPreview({ coverCharge: '$15', ageRestriction: '21+' }).details).toBe('$15, age not understood: 21+')
    expect(scrapedPreview({ ageRestriction: 21 }).details).toBe('Age not understood: 21')
  })

  it('shows the genres', () => {
    expect(scrapedPreview({ genres: ['jazz', 'hip-hop', null] }).genres).toBe('jazz, hip-hop')
    expect(scrapedPreview({ genres: 'jazz' }).genres).toBe('jazz')
  })
})
