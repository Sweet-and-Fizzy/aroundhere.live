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
  it('are all closed on arrival, whatever was open on an earlier visit', () => {
    localStorage.setItem('sidebarSections', '["where"]')
    const { openSection } = useSidebarSections()
    expect(openSection.value).toBeNull()
  })

  it('are open one at a time', () => {
    const { isOpen, toggle } = useSidebarSections()
    toggle('when')
    toggle('what')
    expect([isOpen('when'), isOpen('where'), isOpen('what')]).toEqual([false, false, true])
  })

  it('close when pressed again', () => {
    const { openSection, toggle } = useSidebarSections()
    toggle('what')
    toggle('what')
    expect(openSection.value).toBeNull()
  })

  it('share one state, so another part of the page can open a section', () => {
    const sidebar = useSidebarSections()
    useSidebarSections().open('where')
    expect(sidebar.isOpen('where')).toBe(true)
    useSidebarSections().open('where')
    expect(sidebar.isOpen('where')).toBe(true)
  })

  it('leave nothing behind on the device', () => {
    useSidebarSections().toggle('where')
    expect(localStorage.length).toBe(0)
  })
})
