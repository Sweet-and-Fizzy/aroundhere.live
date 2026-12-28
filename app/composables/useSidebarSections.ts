/**
 * Which section of the desktop filter sidebar is open: one at a time, and none
 * on arrival. One state for the whole page, so something outside the sidebar can
 * open a section.
 */
import type { SidebarSection } from '../lib/sidebar'

export function useSidebarSections() {
  const openSection = useState<SidebarSection | null>('sidebar-open-section', () => null)

  function isOpen(section: SidebarSection): boolean {
    return openSection.value === section
  }

  function open(section: SidebarSection) {
    openSection.value = section
  }

  function toggle(section: SidebarSection) {
    openSection.value = isOpen(section) ? null : section
  }

  return { openSection, isOpen, open, toggle }
}
