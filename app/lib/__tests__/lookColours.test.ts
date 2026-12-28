import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { countLegacyColourClasses, countStyleColours } from '../legacyColours'

describe('countStyleColours', () => {
  it('counts hex and rgb colours inside style blocks', () => {
    expect(countStyleColours('<style scoped>\n.a { color: #2563eb; border: 1px solid #e5e7eb; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1) }\n</style>')).toBe(3)
  })

  it('counts colour keywords and other colour functions', () => {
    expect(countStyleColours('<style scoped>\n.a { color: white; background: black; border-color: hsl(0 0% 50%); outline-color: oklch(70% 0.1 200) }\n</style>')).toBe(4)
  })

  it('ignores colours named in comments', () => {
    expect(countStyleColours('<style scoped>\n/* Leaflet draws popups white, #fff */\n.a { color: var(--look-ink) }\n</style>')).toBe(0)
  })

  it('does not count words that only contain a colour name', () => {
    expect(countStyleColours('<style scoped>\n.a { white-space: nowrap; background: transparent; color: currentColor }\n</style>')).toBe(0)
  })

  it('ignores the named colours of the new look', () => {
    expect(countStyleColours('<style scoped>\n.a { color: var(--look-ink); background: color-mix(in srgb, var(--look-ink) 8%, transparent) }\n</style>')).toBe(0)
  })

  it('ignores colours outside style blocks', () => {
    expect(countStyleColours('<script setup>\nconst pin = "#2563eb"\n</script>\n<template><a href="#top">Top</a></template>')).toBe(0)
  })
})

// Files already moved to the new look, which follow light and dark through the
// named colours. Add a file here when a PR restyles it.
const NEW_LOOK = [
  'app/components/HomeSidebar.vue',
  'app/components/EventFiltersSidebar.vue',
  'app/components/filters/DateRangeFilter.vue',
  'app/components/filters/EventTypeFilter.vue',
  'app/components/filters/FilterSection.vue',
  'app/components/filters/GenreFilter.vue',
  'app/components/filters/LocationFilter.vue',
  'app/components/filters/SidebarForYou.vue',
  'app/components/VenueMap.vue',
  'app/components/map/MapLocateButton.vue',
  'app/components/map/MapLocationSearch.vue',
  'app/pages/account/saved.vue',
  'app/pages/auth/confirm.vue',
  'app/pages/auth/verify.vue',
  'app/pages/unsubscribe.vue',
  'app/pages/account/likes.vue',
  'app/components/LikesPicker.vue',
  'app/components/LikesPreview.vue',
  'app/pages/account.vue',
  'app/pages/account/email.vue',
  'app/pages/account/profile.vue',
  'app/pages/account/calendar.vue',
  'app/pages/account/added.vue',
  'app/components/AccountNav.vue',
  'app/components/AccountSection.vue',
  'app/components/AccountLoading.vue',
  'app/components/ConfirmAddressNotice.vue',
  'app/components/MySubmissions.vue',
  'app/components/MyCalendar.vue',
  'app/components/ModeratedVenues.vue',
  'app/pages/artists/[slug].vue',
  'app/components/ArtistDetails.vue',
  'app/components/FollowEmailNote.vue',
  'app/components/SpotifyPlayerCard.vue',
  'app/components/ChatPanel.vue',
  'app/components/ChatInterface.vue',
  'app/components/chat/ChatEmptyState.vue',
  'app/components/chat/ChatInput.vue',
  'app/components/chat/ChatMessage.vue',
  'app/components/chat/ChatTypingIndicator.vue',
  'app/pages/how-it-works.vue',
  'app/components/AboutWeeklyEmail.vue',
  'app/components/AreaEmailSample.vue',
  'app/pages/choose-area.vue',
  'app/pages/contact.vue',
  'app/pages/playlist.vue',
  'app/pages/privacy.vue',
  'app/pages/login.vue',
  'app/pages/register.vue',
  'app/pages/forgot-password.vue',
  'app/pages/reset-password.vue',
  'app/pages/events/submit.vue',
  'app/pages/venues/[slug]/moderate.vue',
  'app/pages/index.vue',
  'app/components/AreaSetting.vue',
  'app/components/VenueAutocomplete.vue',
  'app/components/ArtistSearchInput.vue',
  'app/components/EventArtistEditor.vue',
  'app/components/VenueClaimModal.vue',
]

describe('files in the new look', () => {
  it.each(NEW_LOOK)('%s uses only the named colours', (file) => {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8')
    expect({ classes: countLegacyColourClasses(source), styles: countStyleColours(source) }).toEqual({ classes: 0, styles: 0 })
  })
})
