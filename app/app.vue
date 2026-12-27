<script setup lang="ts">
// Google sign-in is a redirect, so what it has to say waits in a cookie
const passwordRemoved = useCookie<unknown>('password-removed')
const toast = useToast()

onMounted(() => {
  if (!passwordRemoved.value) return
  passwordRemoved.value = null
  toast.add({
    title: 'Your password was removed',
    description: 'It was set before this email address was confirmed. To set a new one, use "Forgot password" when you sign in. A calendar app subscribed to your events will need subscribing again too.',
    duration: 20000,
  })
})
</script>

<template>
  <UApp>
    <!-- Skip link for keyboard navigation -->
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-marker focus:text-on-marker focus:font-semibold focus:rounded-lg"
    >
      Skip to the main content
    </a>
    <div class="min-h-screen flex flex-col bg-paper text-ink">
      <SiteHeader />

      <!-- Main Content -->
      <!-- A page with a map beside its list (fullWidth in its page meta) uses the
           whole window; the rest keep a readable width -->
      <main
        id="main-content"
        class="flex-1 mx-auto w-full px-4 sm:px-6 lg:px-8 py-6"
        :class="route.meta.fullWidth ? 'max-w-none' : 'max-w-5xl lg:max-w-6xl xl:max-w-7xl'"
      >
        <NuxtRouteAnnouncer />
        <NuxtPage />
        <ClientOnly>
          <SignInActionRunner />
        </ClientOnly>
      </main>

      <BackToTop />
      <ChatPanel />

      <!-- Footer -->
      <footer class="bg-soft border-t border-line look-on-soft">
        <div class="max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto pl-4 sm:pl-6 lg:pl-8 pr-20 py-8 text-sm text-mute grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start">
          <!-- Room on the right keeps the back-to-top button off the links -->
          <div class="space-y-2">
            <p>Event details may change. Always check the venue website before heading out.</p>
            <AreaControl />
            <ColorModeSwitch />
          </div>
          <nav
            aria-label="About this site"
            class="flex flex-wrap gap-x-6 gap-y-2"
          >
            <NuxtLink
              to="/how-it-works"
              class="look-link"
            >
              About
            </NuxtLink>
            <NuxtLink
              to="/contact"
              class="look-link"
            >
              Contact
            </NuxtLink>
            <NuxtLink
              to="/privacy"
              class="look-link"
            >
              Privacy
            </NuxtLink>
          </nav>
        </div>
      </footer>
    </div>
  </UApp>
</template>

<script setup lang="ts">
const route = useRoute()
</script>

<style>
@import "tailwindcss";
@import "@nuxt/ui";
@import "./assets/css/look.css";
</style>
