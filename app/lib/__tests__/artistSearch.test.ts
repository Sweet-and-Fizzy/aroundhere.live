import { describe, expect, it } from 'vitest'
import { artistNamed } from '../artistSearch'

const found = [{ id: '1', name: 'A Band of Brothers' }, { id: '2', name: 'The Quartet' }]

describe('artistNamed', () => {
  it('is the artist found with exactly the name typed, whatever the capitals', () => {
    expect(artistNamed(found, ' the quartet ')).toEqual(found[1])
  })

  it('is nobody when the name typed is not among them, as when the list is from an earlier search', () => {
    expect(artistNamed(found, 'New Act')).toBeUndefined()
    expect(artistNamed([], 'The Quartet')).toBeUndefined()
  })
})
