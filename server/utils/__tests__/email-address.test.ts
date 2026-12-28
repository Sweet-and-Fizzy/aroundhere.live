import { describe, expect, it } from 'vitest'
import { isEmailAddress } from '../email-address'

describe('isEmailAddress', () => {
  it.each(['someone@example.com', ' Some.One+shows@mail.example.co.uk ', "o'neil@example.org"])('takes %j', (value) => {
    expect(isEmailAddress(value)).toBe(true)
  })

  it.each(['', 'plain', 'a@b', 'x0 <victim@example.com>', 'x<victim@example.com>', 'a@b.c,d@e.f', 'a b@example.com', '"a"@example.com', 'a@example.com.', 'a@example.com\u200b', 'a@\uff45xample.com', null, ['a@b.co']])('refuses %j', (value) => {
    expect(isEmailAddress(value)).toBe(false)
  })
})
