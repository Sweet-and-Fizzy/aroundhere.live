<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { MAIN_LINKS, accountLinks, adminLinks, phoneMenu } from '~/lib/siteNav'

// The one header every page uses: logo, main links and the account menu, with
// the links and account folded into a menu below `md`.
const { user, ready: sessionReady, clear: clearSession } = useUserSession()
const route = useRoute()
const router = useRouter()
const { start: startArea } = useArea()

const navUser = computed(() => user.value ? { email: user.value.email as string | undefined, role: user.value.role as string | undefined } : null)

const logoPlaying = ref(false)

// The home area is worked out in the browser, and again when someone signs in or
// out; a list of areas that could not be loaded is asked for again as the visitor
// moves about
let stopArea: (() => void) | undefined
onMounted(() => {
  stopArea = startArea()
  // The logo's meter keeps still for anyone who asks for less motion
  logoPlaying.value = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
})
onUnmounted(() => stopArea?.())

const menuOpen = ref(false)
watch(() => route.fullPath, () => {
  menuOpen.value = false
})

// The menu belongs to narrow screens; widening past `md` (768px) closes it
let wide: ReturnType<typeof window.matchMedia> | undefined
function closeWhenWide(query: { matches: boolean }) {
  if (query.matches) menuOpen.value = false
}
onMounted(() => {
  wide = window.matchMedia('(min-width: 768px)')
  wide.addEventListener('change', closeWhenWide)
})
onUnmounted(() => wide?.removeEventListener('change', closeWhenWide))

async function signOut() {
  menuOpen.value = false
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clearSession()
  router.push('/')
}

const accountMenuItems = computed<DropdownMenuItem[][]>(() => {
  const groups: DropdownMenuItem[][] = [
    [{ label: navUser.value?.email ?? '', type: 'label' }],
    accountLinks(navUser.value),
  ]
  const admin = adminLinks(navUser.value)
  if (admin.length > 0) groups.push(admin)
  groups.push([{ label: 'Sign out', icon: 'i-heroicons-arrow-right-on-rectangle', onSelect: signOut }])
  return groups
})

const menuSections = computed(() => phoneMenu(navUser.value))

const focusRing = 'rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
const menuRow = 'px-3 py-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-white'
</script>

<template>
  <header class="bg-gray-900 text-white">
    <div class="max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="flex justify-between items-center h-16 gap-4">
        <NuxtLink
          to="/"
          class="hover:opacity-80 transition-opacity flex-shrink-0"
          :class="focusRing"
          aria-label="AroundHere home"
        >
          <HeaderLogo
            :playing="logoPlaying"
            aria-hidden="true"
          />
        </NuxtLink>

        <!-- Bar: `md` and up -->
        <div class="hidden md:flex items-center gap-6">
          <nav
            aria-label="Main"
            class="flex items-center gap-6"
          >
            <SiteNavLink
              v-for="link in MAIN_LINKS"
              :key="link.to"
              :link="link"
              class="text-gray-300 hover:text-white transition-colors"
              :class="focusRing"
              active-class="text-white font-medium"
            />
          </nav>

          <!-- Loading state while session loads -->
          <div
            v-if="!sessionReady"
            class="w-20 h-8 bg-gray-700 rounded-lg animate-pulse"
          />

          <UDropdownMenu
            v-else-if="user"
            :items="accountMenuItems"
            :content="{ align: 'end' }"
          >
            <button
              type="button"
              class="flex items-center gap-1 text-gray-300 hover:text-white transition-colors"
              :class="focusRing"
              aria-label="Your account"
            >
              <UIcon
                name="i-heroicons-user-circle"
                class="w-5 h-5"
                aria-hidden="true"
              />
              <UIcon
                name="i-heroicons-chevron-down"
                class="w-4 h-4"
                aria-hidden="true"
              />
            </button>
          </UDropdownMenu>

          <NuxtLink
            v-else
            to="/login"
            class="flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-colors text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <UIcon
              name="i-heroicons-user-circle"
              class="w-4 h-4"
              aria-hidden="true"
            />
            Sign in
          </NuxtLink>
        </div>

        <!-- Menu: below `md`. A dialog, so focus stays inside it, Escape closes it
             and focus goes back to this button -->
        <USlideover
          v-model:open="menuOpen"
          side="right"
          title="Menu"
          description="Pages and your account."
          :ui="{ content: 'bg-gray-900 text-white divide-y-0 sm:max-w-sm' }"
        >
          <button
            type="button"
            class="md:hidden p-2 -mr-2 text-gray-300 hover:text-white transition-colors"
            :class="focusRing"
            aria-label="Menu"
          >
            <UIcon
              name="i-heroicons-bars-3"
              class="w-6 h-6"
              aria-hidden="true"
            />
          </button>

          <template #content>
            <div class="flex justify-between items-center h-16 px-4 flex-shrink-0 border-b border-gray-700">
              <span
                class="font-medium"
                aria-hidden="true"
              >Menu</span>
              <button
                type="button"
                class="p-2 -mr-2 text-gray-300 hover:text-white transition-colors"
                :class="focusRing"
                aria-label="Close menu"
                @click="menuOpen = false"
              >
                <UIcon
                  name="i-heroicons-x-mark"
                  class="w-6 h-6"
                  aria-hidden="true"
                />
              </button>
            </div>

            <div class="flex-1 overflow-y-auto px-2 py-3">
              <template
                v-for="(section, index) in menuSections"
                :key="section.id"
              >
                <nav
                  :aria-label="section.heading ?? (section.id === 'pages' ? 'Main' : 'Account')"
                  class="flex flex-col gap-1"
                  :class="index > 0 ? 'border-t border-gray-700 mt-3 pt-3' : ''"
                >
                  <h2
                    v-if="section.heading"
                    class="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-400"
                  >
                    {{ section.heading }}
                  </h2>
                  <p
                    v-if="section.note"
                    class="px-3 pb-1 text-sm text-gray-400 truncate"
                  >
                    {{ section.note }}
                  </p>

                  <SiteNavLink
                    v-for="link in section.links"
                    :key="link.to"
                    :link="link"
                    :class="menuRow"
                    active-class="text-white bg-gray-800 font-medium"
                    @click="menuOpen = false"
                  >
                    <UIcon
                      v-if="link.icon"
                      :name="link.icon"
                      class="w-4 h-4"
                      aria-hidden="true"
                    />
                    {{ link.label }}
                  </SiteNavLink>

                  <button
                    v-if="section.signOut"
                    type="button"
                    class="w-full text-left"
                    :class="menuRow"
                    @click="signOut"
                  >
                    <UIcon
                      name="i-heroicons-arrow-right-on-rectangle"
                      class="w-4 h-4"
                      aria-hidden="true"
                    />
                    Sign out
                  </button>
                </nav>
              </template>
            </div>
          </template>
        </USlideover>
      </div>
    </div>
  </header>
</template>
