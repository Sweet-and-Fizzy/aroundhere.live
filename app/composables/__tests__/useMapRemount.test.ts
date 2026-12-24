import { describe, it, expect, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useMapRemount } from '../useMapRemount'

const picks = ref(0)
vi.stubGlobal('useArea', () => ({ picks }))

describe('a map that reopens because the home area changed', () => {
  it('is keyed on the change, so an open map is rebuilt on the new view', () => {
    const { key } = useMapRemount(() => true)
    const before = key.value
    picks.value++
    expect(key.value).not.toBe(before)
  })

  it('keeps quiet when it was open at the time, so it does not narrow the list again by itself', async () => {
    const open = ref(true)
    const { quiet } = useMapRemount(() => open.value)
    expect(quiet.value).toBe(false)
    picks.value++
    await nextTick()
    expect(quiet.value).toBe(true)
  })

  it('only until the rebuilt map has reported where it opened, so a person\'s move narrows', async () => {
    const { quiet, settled } = useMapRemount(() => true)
    picks.value++
    await nextTick()
    settled()
    expect(quiet.value).toBe(false)
  })

  it('narrows as usual the next time a person opens it', async () => {
    const open = ref(true)
    const { quiet } = useMapRemount(() => open.value)
    picks.value++
    await nextTick()
    open.value = false
    await nextTick()
    open.value = true
    await nextTick()
    expect(quiet.value).toBe(false)
  })

  it('narrows as usual when it was closed while the area changed', async () => {
    const open = ref(false)
    const { quiet } = useMapRemount(() => open.value)
    picks.value++
    await nextTick()
    open.value = true
    await nextTick()
    expect(quiet.value).toBe(false)
  })
})
