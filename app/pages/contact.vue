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
  ogImage: `${config.public.siteUrl}/og-image.png?v=2`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: 'Contact - AroundHere.live',
  twitterDescription: 'Suggest a venue, report a mistake, or change how your venue is listed on AroundHere.live.',
  twitterImage: `${config.public.siteUrl}/og-image.png?v=2`,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})
</script>

<template>
  <div class="mx-auto max-w-2xl py-4 text-ink sm:py-8">
    <h1 class="font-display text-3xl font-bold leading-tight sm:text-4xl">
      Contact
    </h1>
    <p class="mt-4 text-lg">
      Email us at <a
        href="mailto:whatsup@aroundhere.live"
        class="look-link"
      >whatsup@aroundhere.live</a>
    </p>

    <section
      class="mt-10"
      aria-labelledby="contact-suggestions"
    >
      <h2
        id="contact-suggestions"
        class="text-2xl font-bold"
      >
        Suggestions and mistakes
      </h2>
      <p class="mt-2">
        Tell us about a venue we're missing, a listing that's wrong, or something the site should do. If you know about an event that isn't listed, you can <NuxtLink
          to="/events/submit"
          class="look-link"
        >submit it yourself</NuxtLink>.
      </p>
    </section>

    <section
      class="mt-10"
      aria-labelledby="contact-venues"
    >
      <h2
        id="contact-venues"
        class="text-2xl font-bold"
      >
        Venues and promoters
      </h2>
      <p class="mt-2">
        If your events are listed wrong, or your venue's details or logo need changing, write to us and we'll fix it.
      </p>
      <p class="mt-3">
        Listings come from public sources. If you'd rather not be included, ask and we'll take your venue or events down.
      </p>
    </section>
  </div>
</template>
