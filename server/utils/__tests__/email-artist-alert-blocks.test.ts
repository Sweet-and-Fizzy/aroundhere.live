import { describe, it, expect } from 'vitest'
import { artistAlertFollowLine, artistAlertIntro } from '../email-artist-alert-blocks'

describe('the line saying which act a person follows', () => {
  it('is left out when the title is just the artist', () => {
    expect(artistAlertFollowLine('The Bromantics', ['The Bromantics'])).toBe('')
    expect(artistAlertFollowLine('THE BROMANTICS', ['The Bromantics'])).toBe('')
    expect(artistAlertFollowLine('Bromantics!', ['The Bromantics'])).toBe('')
    expect(artistAlertFollowLine('  the   bromantics. ', ['Bromantics'])).toBe('')
    expect(artistAlertFollowLine('Guns N\' Roses', ['Guns N Roses'])).toBe('')
  })

  it('is left out when the title is just the artists, all of them followed', () => {
    expect(artistAlertFollowLine('The Toasters / PWRUP', ['PWRUP', 'The Toasters'])).toBe('')
  })

  it('says which act the person follows on a bill of several', () => {
    expect(artistAlertFollowLine('The Toasters / Valley Moonstompers Society / PWRUP / Irish Lasagne', ['The Toasters']))
      .toBe('You follow The Toasters')
    expect(artistAlertFollowLine('The Bromantics with Zyn', ['The Bromantics'])).toBe('You follow The Bromantics')
  })

  it('names the artist when the title does not', () => {
    expect(artistAlertFollowLine('Ska Night', ['The Toasters'])).toBe('You follow The Toasters')
    // "Toast" is not "The Toasters"
    expect(artistAlertFollowLine('Toast', ['The Toasters'])).toBe('You follow The Toasters')
    expect(artistAlertFollowLine('The Toasters', ['The Toasters', 'PWRUP'])).toBe('You follow The Toasters and PWRUP')
    // Parts of a word are not names
    expect(artistAlertFollowLine('Lowell', ['Low', 'Ell'])).toBe('You follow Low and Ell')
  })

  it('is left out when followed acts are joined by a word or a sign', () => {
    for (const joined of ['and', 'with', 'w/', '&', '+', ',', '/', 'AND', 'With']) {
      expect(artistAlertFollowLine(`Dar Williams ${joined} Lucy Kaplansky`, ['Dar Williams', 'Lucy Kaplansky'])).toBe('')
    }
    expect(artistAlertFollowLine('Dar Williams, Lucy Kaplansky and Low', ['Low', 'Dar Williams', 'Lucy Kaplansky'])).toBe('')
  })

  it('still says who is followed when an act joined on is not', () => {
    expect(artistAlertFollowLine('Dar Williams and Lucy Kaplansky', ['Dar Williams'])).toBe('You follow Dar Williams')
    expect(artistAlertFollowLine('Dar Williams w/ Lucy Kaplansky', ['Lucy Kaplansky'])).toBe('You follow Lucy Kaplansky')
  })

  it('keeps a joining word that is part of a name', () => {
    expect(artistAlertFollowLine('Florence and the Machine', ['Florence and the Machine'])).toBe('')
    expect(artistAlertFollowLine('Florence and the Machine', ['Florence'])).toBe('You follow Florence')
  })

  it('compares accents and letter forms the same way on both sides', () => {
    // Composed and decomposed forms of the same name
    expect(artistAlertFollowLine('Sigur R\u00f3s', ['Sigur Ro\u0301s'])).toBe('')
    expect(artistAlertFollowLine('Sigur Ros', ['Sigur R\u00f3s'])).toBe('')
    expect(artistAlertFollowLine('Beyonc\u00e9', ['BEYONCE'])).toBe('')
    // Full-width letters
    expect(artistAlertFollowLine('\uff21\uff22\uff22\uff21', ['ABBA'])).toBe('')
  })

  it('compares a name that is only "the" or only signs as it is written', () => {
    expect(artistAlertFollowLine('The The', ['The The'])).toBe('')
    expect(artistAlertFollowLine(' the the ', ['The The'])).toBe('')
    expect(artistAlertFollowLine('!!!', ['!!!'])).toBe('')
    expect(artistAlertFollowLine('+/-', ['+/-'])).toBe('')
    expect(artistAlertFollowLine('!!! / Other Band', ['!!!'])).toBe('You follow !!!')
    expect(artistAlertFollowLine('Other Band', ['!!!'])).toBe('You follow !!!')
    expect(artistAlertFollowLine('Low', ['Low', '!!!'])).toBe('You follow Low and !!!')
    expect(artistAlertFollowLine('The The and Low', ['The The', 'Low'])).toBe('')
  })

  it('names an artist once when it is followed under two records', () => {
    expect(artistAlertFollowLine('Ska Night', ['The Toasters', 'the toasters', 'PWRUP'])).toBe('You follow The Toasters and PWRUP')
    expect(artistAlertFollowLine('The Toasters', ['The Toasters', 'Toasters'])).toBe('')
  })

  it('lists several followed artists in a sentence', () => {
    expect(artistAlertFollowLine('Ska Night', ['A', 'B'])).toBe('You follow A and B')
    expect(artistAlertFollowLine('Ska Night', ['A', 'B', 'C'])).toBe('You follow A, B and C')
  })

  it('is left out when no followed artist is known', () => {
    expect(artistAlertFollowLine('Ska Night', [])).toBe('')
  })
})

describe('the opening line of an artist alert', () => {
  it('counts shows and artists correctly in every case', () => {
    expect(artistAlertIntro(1, 1)).toBe('An artist you follow has a new show in your area.')
    expect(artistAlertIntro(3, 1)).toBe('An artist you follow has 3 new shows in your area.')
    expect(artistAlertIntro(3, 2)).toBe('Artists you follow have 3 new shows in your area.')
    expect(artistAlertIntro(1, 2)).toBe('Artists you follow have a new show in your area.')
  })

  it('still reads right when no artist name is known', () => {
    expect(artistAlertIntro(3, 1, true)).toBe('An artist you follow has 3 new shows in your areas.')
    expect(artistAlertIntro(1, 0)).toBe('An artist you follow has a new show in your area.')
    expect(artistAlertIntro(2, 0)).toBe('Artists you follow have 2 new shows in your area.')
  })
})
