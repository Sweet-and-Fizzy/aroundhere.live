import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { useSidebarSections } from '../useSidebarSections'

const store = new Map<string, Ref>()
vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
  if (!store.has(key)) store.set(key, ref(init?.()))
  return store.get(key)
})

beforeEach(() => {
  store.clear()
  localStorage.clear()
})

describe('the sidebar sections', () => {
  it('are all folded before anything is restored, as the server renders them', () => {
    const { isOpen } = useSidebarSections()
    expect(['when', 'where', 'what', 'forYou', 'myEvents'].some(s => isOpen(s as 'when'))).toBe(false)
  })

  it('open and close independently', () => {
    const { isOpen, toggle } = useSidebarSections()
    toggle('when')
    toggle('what')
    expect([isOpen('when'), isOpen('where'), isOpen('what')]).toEqual([true, false, true])
    toggle('when')
    expect([isOpen('when'), isOpen('what')]).toEqual([false, true])
  })

  it('are remembered on the device, each one separately', () => {
    const first = useSidebarSections()
    first.toggle('where')
    first.toggle('forYou')
    store.clear()
    const second = useSidebarSections()
    expect(second.isOpen('where')).toBe(false)
    second.restore()
    expect([second.isOpen('when'), second.isOpen('where'), second.isOpen('forYou')]).toEqual([false, true, true])
  })

  it('share one state, so another part of the page can open a section', () => {
    const sidebar = useSidebarSections()
    useSidebarSections().open('where')
    expect(sidebar.isOpen('where')).toBe(true)
    expect(JSON.parse(localStorage.getItem('sidebarSections')!)).toEqual(['where'])
  })

  it('take over the old single open section and drop the stored chat tab, once', () => {
    localStorage.setItem('eventFiltersSection', 'location')
    localStorage.setItem('sidebarActiveTab', 'chat')
    const { isOpen, restore } = useSidebarSections()
    restore()
    expect(isOpen('where')).toBe(true)
    expect(localStorage.getItem('eventFiltersSection')).toBeNull()
    expect(localStorage.getItem('sidebarActiveTab')).toBeNull()
    localStorage.setItem('sidebarActiveTab', 'chat')
    restore()
    expect(localStorage.getItem('sidebarActiveTab')).toBe('chat')
  })

  it('still work when storage is unavailable', () => {
    const storage = Object.getPrototypeOf(localStorage)
    const broken = vi.spyOn(storage, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    const getBroken = vi.spyOn(storage, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const { isOpen, toggle, restore } = useSidebarSections()
    expect(() => restore()).not.toThrow()
    toggle('when')
    expect(isOpen('when')).toBe(true)
    broken.mockRestore()
    getBroken.mockRestore()
  })

  it('opening a section that is already open saves nothing again', () => {
    const { open, toggle } = useSidebarSections()
    toggle('where')
    localStorage.removeItem('sidebarSections')
    open('where')
    expect(localStorage.getItem('sidebarSections')).toBeNull()
    open('what')
    expect(JSON.parse(localStorage.getItem('sidebarSections')!)).toEqual(['where', 'what'])
  })
})
