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
      class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary-600 focus:text-white focus:rounded"
    >
      Skip to main content
    </a>
    <div class="min-h-screen flex flex-col bg-gray-50">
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
      <footer class="bg-gray-100 border-t border-gray-200">
        <div class="max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 text-center text-gray-500 text-sm space-y-2">
          <p>Event details may change. Always check the venue website before heading out.</p>
          <AreaControl />
          <p>
            AroundHere
            <span class="mx-2">·</span>
            <NuxtLink
              to="/how-it-works"
              class="hover:text-gray-700"
            >
              How It Works
            </NuxtLink>
            <span class="mx-2">·</span>
            <NuxtLink
              to="/privacy"
              class="hover:text-gray-700"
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

/* Apply Nunito Sans font */
@theme {
  --font-sans: 'Nunito Sans', ui-sans-serif, system-ui, sans-serif;
}

/* Override Nuxt UI CSS variables for darker text */
:root {
  --ui-text: #111827;
  --ui-text-dimmed: #111827;
  --ui-text-muted: #374151;
  --ui-text-highlighted: #111827;
  --ui-border: #9ca3af;
  --ui-border-accented: #6b7280;
}

/* Form control overrides for better contrast */
input,
textarea,
select,
button[role="combobox"],
[data-radix-collection-item] {
  color: #111827 !important;
}

input::placeholder,
textarea::placeholder {
  color: #111827 !important;
}

/* Force ring/border color on inputs */
.ring-inset {
  --tw-ring-color: #111827 !important;
}

:root {
  --ui-border-inset: #111827;
}

</style>
