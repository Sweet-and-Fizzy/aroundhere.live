import { describe, expect, it } from 'vitest'
import { firstPrice, rowHoverText, rowWhat } from '../listRow'

describe('the price in the list', () => {
  it('is the amount when there is one', () => {
    expect(firstPrice('$30')).toBe('$30')
    expect(firstPrice('$49.45')).toBe('$49.45')
  })

  it('drops cents that are zero', () => {
    expect(firstPrice('$14.00')).toBe('$14')
  })

  it('is the first amount of a range or a list', () => {
    expect(firstPrice('$26.69-$32.34')).toBe('$26.69')
    expect(firstPrice('$20 Advanced, $25 Day of Show, $5 Student')).toBe('$20')
    expect(firstPrice('Sliding Scale $45-95/person')).toBe('$45')
  })

  it('finds the amount after other words', () => {
    expect(firstPrice('Tickets go on sale Friday. General Public: $28; Students: $12')).toBe('$28')
  })

  it('says free when the event is free', () => {
    expect(firstPrice('Free')).toBe('Free')
    expect(firstPrice('FREE admission')).toBe('Free')
  })

  it('prefers an amount over a mention of free', () => {
    expect(firstPrice('$10 cover at the door, $5 students, free to jam')).toBe('$10')
  })

  it('says free when free comes before any amount', () => {
    expect(firstPrice('Free, $10 suggested donation')).toBe('Free')
  })

  it('reads an amount with a thousands comma whole', () => {
    expect(firstPrice('$1,200 for a table')).toBe('$1,200')
  })

  it('is nothing when the text names no price', () => {
    expect(firstPrice('Purchase tickets')).toBeNull()
    expect(firstPrice('Coming Soon')).toBeNull()
    expect(firstPrice(null)).toBeNull()
    expect(firstPrice('')).toBeNull()
  })
})

describe('what kind of event a row says it is', () => {
  it('is its genres, up to two', () => {
    expect(rowWhat(['Folk', 'Bluegrass', 'Country'], 'Live Music', false)).toBe('Folk, Bluegrass')
  })

  it('is the kind of event when there are no genres', () => {
    expect(rowWhat([], 'Comedy', false)).toBe('Comedy')
  })

  it('leaves out the kind when the list is already only that kind', () => {
    expect(rowWhat([], 'Comedy', true)).toBe('')
  })

  it('does not say live music, which nearly every row would', () => {
    expect(rowWhat([], 'Live Music', false)).toBe('')
  })

  it('does not count live music as a genre either', () => {
    expect(rowWhat(['Live Music'], 'Live Music', false)).toBe('')
    expect(rowWhat(['Live Music', 'Jazz'], 'Live Music', false)).toBe('Jazz')
  })
})

describe('the hover text for a row, which may be cut short on screen', () => {
  it('gives the title, venue and town in full', () => {
    expect(rowHoverText({ title: 'A Very Long Title', venue: 'Iron Horse Music Hall', town: 'Northampton' }))
      .toBe('A Very Long Title, Iron Horse Music Hall, Northampton')
  })

  it('leaves out what is not known', () => {
    expect(rowHoverText({ title: 'A Show', venue: null, town: null })).toBe('A Show')
  })

  it('explains a time that is not confirmed', () => {
    expect(rowHoverText({ title: 'A Show', venue: 'The Drake', town: null, timeHint: 'Time not confirmed, check with the venue' }))
      .toBe('A Show, The Drake. Time not confirmed, check with the venue')
  })
})
