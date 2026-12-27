<script setup lang="ts">
const config = useRuntimeConfig()
const canonicalUrl = `${config.public.siteUrl}/contact`

useSeoMeta({
  title: 'Contact - AroundHere.live',
  description: 'Suggest a venue, report a mistake, or change how your venue is listed on AroundHere.live.',
  // Open Graph
  ogTitle: 'Contact - AroundHere.live',
  ogDescription: 'Suggest a venue, report a mistake, or change how your venue is listed on AroundHere.live.',
  ogUrl: canonicalUrl,
  ogType: 'website',
  ogImage: `${config.public.siteUrl}/og-image.png`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: 'Contact - AroundHere.live',
  twitterDescription: 'Suggest a venue, report a mistake, or change how your venue is listed on AroundHere.live.',
  twitterImage: `${config.public.siteUrl}/og-image.png`,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})
</script>

<template>
  <div class="px-2 sm:px-0">
    <!-- Hero Header -->
    <div
      class="text-white py-6 px-4 sm:py-10 sm:px-6 rounded-lg sm:rounded-xl mb-4 sm:mb-8"
      style="background: radial-gradient(ellipse at center, #374151 0%, #1f2937 60%, #111827 100%);"
    >
      <div class="text-center">
        <h1 class="text-2xl sm:text-3xl font-bold mb-1 sm:mb-2">
          Contact
        </h1>
        <p class="text-sm sm:text-lg text-white/90">
          Suggestions, mistakes and venue changes
        </p>
      </div>
    </div>

    <div class="max-w-2xl mx-auto">
      <div class="grid gap-6">
        <!-- Suggestions -->
        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon
                name="i-heroicons-light-bulb"
                class="w-5 h-5 text-primary-500"
              />
              <span class="font-semibold">Have a suggestion?</span>
            </div>
          </template>
          <p class="text-gray-600">
            Tell us about a venue we're missing, a listing that's wrong, or something the site should do.
          </p>
        </UCard>

        <!-- Venue owners -->
        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon
                name="i-heroicons-building-storefront"
                class="w-5 h-5 text-primary-500"
              />
              <span class="font-semibold">Venues and promoters</span>
            </div>
          </template>
          <p class="text-gray-600 mb-3">
            If your events are listed wrong, or your venue's details or logo need changing, write to us and we'll fix it.
          </p>
          <p class="text-gray-600">
            Listings come from public sources. If you'd rather not be included, ask and we'll take your venue or events down.
          </p>
        </UCard>

        <!-- Contact -->
        <UCard class="bg-gray-50">
          <div class="text-center py-4">
            <p class="text-gray-600 mb-4">
              Email us at
            </p>
            <a
              href="mailto:whatsup@aroundhere.live"
              class="inline-flex items-center gap-2 text-xl font-medium text-primary-600 hover:text-primary-700"
            >
              <UIcon
                name="i-heroicons-envelope"
                class="w-6 h-6"
              />
              whatsup@aroundhere.live
            </a>
          </div>
        </UCard>
      </div>

      <!-- Back link -->
      <div class="mt-8 text-center">
        <UButton
          to="/"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-left"
        >
          Back to events
        </UButton>
      </div>
    </div>
  </div>
</template>
