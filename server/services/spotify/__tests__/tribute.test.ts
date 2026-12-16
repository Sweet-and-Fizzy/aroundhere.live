import { describe, it, expect } from 'vitest'
import { looksLikeTribute } from '../tribute'

describe('looksLikeTribute', () => {
  it.each([
    ['Crush: Dave Matthews Band Tribute', null],
    ['SPARKLETOWN 3- A Tribute to Kate Lorenz', null],
    ['Noise Pollution - The AC/DC Experience', null],
    ['The Machine performs Pink Floyd', null],
    ['Billy Prine: The Songs of John Prine', null],
    ['Good Stuff — Steely Dan / Sting', 'GOOD STUFF is an all-professional tribute act celebrating the music of Steely Dan.'],
    ['Friday Night', 'New England’s favorite 80s cover band.'],
  ])('flags %s', (title, description) => {
    expect(looksLikeTribute({ title, description })).toBe(true)
  })

  it.each([
    ['Lúnasa’s Irish Solstice Celebration', 'Tickets will be distributed by newsletter.'],
    ['Zyn', null],
    ['Haley Heynderickx', 'Her album is a joy to experience live.'],
  ])('leaves %s alone', (title, description) => {
    expect(looksLikeTribute({ title, description })).toBe(false)
  })
})
