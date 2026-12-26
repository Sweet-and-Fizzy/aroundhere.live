/**
 * Which sections of the desktop filter sidebar are open. Any number can be open
 * at once and each is remembered on the device. One state for the whole page,
 * so something outside the sidebar can open a section.
 *
 * Everything is folded until restore() runs, which is after mount so the first
 * render matches the server's.
 */
import { restoreOpenSections, toggledSection, withSectionOpen, OPEN_SECTIONS_KEY, type SidebarSection } from '../lib/sidebar'

export function useSidebarSections() {
  const openSections = useState<SidebarSection[]>('sidebar-open-sections', () => [])

  function save() {
    try {
      localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(openSections.value))
    } catch {
      // Storage can be unavailable
    }
  }

  // Read what this device saved, migrating the old single-section key the first time
  function restore() {
    try {
      openSections.value = restoreOpenSections(localStorage)
    } catch {
      // Storage can be unavailable (private mode, blocked site data)
    }
  }

  function isOpen(section: SidebarSection): boolean {
    return openSections.value.includes(section)
  }

  function toggle(section: SidebarSection) {
    openSections.value = toggledSection(openSections.value, section)
    save()
  }

  function open(section: SidebarSection) {
    if (isOpen(section)) return
    openSections.value = withSectionOpen(openSections.value, section)
    save()
  }

  return { openSections, restore, isOpen, toggle, open }
}
