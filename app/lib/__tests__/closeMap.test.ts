import { describe, expect, it } from 'vitest'
import { closeMap } from '../closeMap'

describe('closing a map', () => {
  it('ends a zoom first, or Leaflet finishes it on a map that is gone', () => {
    let zoomingWhenRemoved: boolean | undefined
    const map = {
      _animatingZoom: true,
      remove() { zoomingWhenRemoved = this._animatingZoom },
    }
    closeMap(map)
    expect(zoomingWhenRemoved).toBe(false)
  })
})
