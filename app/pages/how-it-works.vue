<script setup lang="ts">
// The About page. Its address is the one it had as "How it works".
import { coveredAreas } from '~/lib/aboutPage'

const config = useRuntimeConfig()
const canonicalUrl = `${config.public.siteUrl}/how-it-works`
const description = 'aroundhere gathers the calendars of local venues every day, so you can see what\'s on around you in one place.'

useSeoMeta({
  title: 'About - AroundHere',
  description,
  ogTitle: 'About - AroundHere',
  ogDescription: description,
  ogUrl: canonicalUrl,
  ogType: 'website',
  ogImage: `${config.public.siteUrl}/og-image.png`,
})
useHead({ link: [{ rel: 'canonical', href: canonicalUrl }] })

// Reduced before it is kept, so areas not open yet are never in the page
const { data: areas } = await useFetch('/api/regions', {
  key: 'about-areas',
  transform: data => coveredAreas(data.regions),
  default: () => [],
})

const { open: chatOpen } = useChatPanel()
</script>

<template>
  <div class="mx-auto max-w-2xl py-4 text-ink sm:py-8">
    <h1 class="font-display text-3xl font-bold leading-tight sm:text-4xl">
      Every show around here, in one place
    </h1>
    <p class="mt-4 text-lg">
      aroundhere gathers the calendars of local venues every day, so you don't have to check them one by one.
      <template v-if="areas.length">
        It covers <template
          v-for="area in areas"
          :key="area.to"
        >
          <NuxtLink
            :to="area.to"
            class="look-link"
          >{{ area.name }}</NuxtLink>{{ area.after }}
        </template> so far.
      </template>
    </p>

    <section
      class="mt-10"
      aria-labelledby="about-email"
    >
      <h2
        id="about-email"
        class="text-2xl font-bold"
      >
        The Wednesday email
      </h2>
      <p class="mb-5 mt-2">
        Every Wednesday morning: picks chosen from what you've told us you like, the events you've saved, and the week's music around your area.
      </p>
      <AboutWeeklyEmail />
    </section>

    <section
      class="mt-10"
      aria-labelledby="about-yours"
    >
      <h2
        id="about-yours"
        class="text-2xl font-bold"
      >
        Make it yours
      </h2>
      <ul class="mt-2 space-y-2">
        <li>
          <NuxtLink
            to="/account/likes"
            class="look-link"
          >Say what you like</NuxtLink>: kinds of music, a sentence about your taste, or both.
        </li>
        <li><strong>Follow artists</strong> and get an email when they announce a show around your area.</li>
        <li><strong>Save events</strong> you're thinking about, and they come back in the Wednesday email.</li>
      </ul>
    </section>

    <section
      class="mt-10"
      aria-labelledby="about-listings"
    >
      <h2
        id="about-listings"
        class="text-2xl font-bold"
      >
        Where the listings come from
      </h2>
      <p class="mt-2">
        Mostly straight from each venue's own calendar, checked twice a day. People add events too. Event pages link back to where the listing came from, so you can check the details before you head out.
      </p>
      <p class="mt-3">
        If something's wrong, use "Report a problem" on the event or venue page and a person will fix it.
      </p>
    </section>

    <section
      class="mt-10"
      aria-labelledby="about-who"
    >
      <h2
        id="about-who"
        class="text-2xl font-bold"
      >
        Who's behind it
      </h2>
      <p class="mt-2">
        aroundhere started in Western Massachusetts, made by people who love live music and wanted one place to see what's on. We built it so the small rooms get noticed alongside the big ones.
      </p>
    </section>

    <section
      class="mt-10"
      aria-labelledby="about-missing"
    >
      <h2
        id="about-missing"
        class="text-2xl font-bold"
      >
        Something missing?
      </h2>
      <ul class="mt-2 space-y-2">
        <li>
          <NuxtLink
            to="/events/submit"
            class="look-link"
          >Submit an event</NuxtLink> that isn't listed.
        </li>
        <li>
          <NuxtLink
            to="/contact"
            class="look-link"
          >Suggest a venue</NuxtLink>, or tell us anything else.
        </li>
        <li>
          Run a venue? <NuxtLink
            to="/venues"
            class="look-link"
          >Find its page</NuxtLink>, sign in and claim it.
        </li>
        <li>
          <button
            type="button"
            class="look-link"
            @click="chatOpen = true"
          >
            Ask a question
          </button> about what's on.
        </li>
      </ul>
    </section>
  </div>
</template>
