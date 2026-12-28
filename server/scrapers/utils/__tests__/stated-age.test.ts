import { describe, expect, it } from 'vitest'
import { statedAge } from '../ages'

it.each([
  ['This is a 21+ event (Physical ID required)', 'TWENTY_ONE_PLUS'],
  ['Doors at 7. 18 and over.', 'EIGHTEEN_PLUS'],
  ['21+ to drink. All ages welcome.', 'ALL_AGES'],
  ['All ages until 9pm, 21+ after', 'TWENTY_ONE_PLUS'],
  ['Not all ages. 18+', 'EIGHTEEN_PLUS'],
  ['Not an all ages show, 21+', 'TWENTY_ONE_PLUS'],
  ['All ages welcome before 9pm, 21+ after', 'TWENTY_ONE_PLUS'],
  ['18+ $20 adv, all ages matinee', 'EIGHTEEN_PLUS'],
  ['No one under 21 admitted', 'TWENTY_ONE_PLUS'],
  ['Nobody under the age of 18 will be admitted', 'EIGHTEEN_PLUS'],
  ['Free for kids under 18 and over 65', undefined],
  ['All ages. Doors before 8', 'ALL_AGES'],
  ['Formed at 21 Spring St, with 18 songs', undefined],
])('reads the age in "%s"', (text, expected) => {
  expect(statedAge(text)).toBe(expected)
})

describe('a number that is not an age', () => {
  it.each(['$18 + fees', '$21 + tax', '$16 + $3 fee', 'Dec 18 & up', 'January 21 and over', '$ 18+ fees'])('is not taken for one: %s', (text) => {
    expect(statedAge(text)).toBeUndefined()
  })

  it('does not hide the age beside it', () => {
    expect(statedAge('$21 + fees, 18+')).toBe('EIGHTEEN_PLUS')
    expect(statedAge('$18 + tax. All are welcome. All ages')).toBe('ALL_AGES')
  })
})
