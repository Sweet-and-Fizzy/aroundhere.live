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
      <main
        id="main-content"
        class="flex-1 max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6"
      >
        <NuxtRouteAnnouncer />
        <NuxtPage />
      </main>

      <!-- Footer -->
      <footer class="bg-soft border-t border-line">
        <div class="max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 text-center text-mute text-sm space-y-2">
          <p>Event details may change. Always check the venue website before heading out.</p>
          <AreaControl />
          <ColorModeSwitch />
          <p>
            AroundHere
            <span class="mx-2">·</span>
            <NuxtLink
              to="/how-it-works"
              class="hover:text-ink"
            >
              How It Works
            </NuxtLink>
            <span class="mx-2">·</span>
            <NuxtLink
              to="/privacy"
              class="hover:text-ink"
            >
              Privacy
            </NuxtLink>
          </p>
        </div>
      </footer>
    </div>
  </UApp>
</template>

<style>
@import "tailwindcss";
@import "@nuxt/ui";
@import "./assets/css/look.css";
</style>
