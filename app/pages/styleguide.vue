<script setup lang="ts">
import type { Event } from '~/composables/useEvents'

// The shared pieces every page is built from, drawn with the real components.
// It is a working reference and the page the browser accessibility tests check,
// so it is kept out of search engines and out of the menus.
useSeoMeta({
  title: 'Pattern sheet',
  robots: 'noindex, nofollow',
})

const name = ref('Sam')
const email = ref('')
const badEmail = ref('sam@example')
const area = ref('Pioneer Valley')
const areas = ['Pioneer Valley', 'New Haven', 'Southern Vermont']
const report = ref('')
const comedy = ref(true)
const openMic = ref(false)
const howOften = ref('weekly')
const shownAs = ref<'card' | 'compact'>('card')
const howOftenChoices = [
  { label: 'Every Wednesday', value: 'weekly' },
  { label: 'Only when an artist I follow is playing', value: 'alerts' },
  { label: 'Never', value: 'never' },
]
const artistAlerts = ref(true)
const weeklyEmail = ref(false)

// A drawn stand-in for a poster, so the page loads nothing from outside
const examplePoster = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="#243b53"/><circle cx="150" cy="150" r="80" fill="#f0b429"/><rect x="40" y="290" width="220" height="18" fill="#fff"/><rect x="40" y="325" width="140" height="12" fill="#fff"/></svg>')}`

const exampleEvent = (over: Partial<Event>) => ({
  id: 'example',
  slug: 'example',
  startsAt: '2026-12-26T20:00:00-05:00',
  eventType: 'MUSIC',
  venue: { name: 'The Example Room', city: 'Sampleton', slug: 'the-example-room' },
  ...over,
}) as Event

const posters = [
  exampleEvent({ id: 'p1', title: 'An Example Night', imageUrl: examplePoster }),
  exampleEvent({ id: 'p2', title: 'Placeholder Trio' }),
  exampleEvent({ id: 'p3', title: 'An Evening of Sample Chamber Music' }),
]

const rows = [
  exampleEvent({ id: 'r1', title: 'An Example Night', coverCharge: '$20 advance, $25 door', canonicalGenres: ['folk', 'bluegrass'] }),
  exampleEvent({ id: 'r2', title: 'Placeholder Comedy Hour', startsAt: '2026-12-26T21:30:00-05:00', eventType: 'COMEDY', coverCharge: 'Free' }),
]

const scrapers = [
  { venue: 'The Example Room', lastRun: 'Today, 4:00 AM', found: 41, status: 'Working', ok: true },
  { venue: 'Sample Hall', lastRun: 'Today, 4:00 AM', found: 28, status: 'Working', ok: true },
  { venue: 'Placeholder Theatre', lastRun: 'Today, 4:00 AM', found: 0, status: 'Found nothing', ok: false },
]
</script>

<template>
  <div class="max-w-4xl mx-auto pb-16">
    <h1 class="text-4xl font-extrabold mb-2">
      Pattern sheet
    </h1>
    <p class="text-mute max-w-prose mb-8">
      The pieces every page is built from. Settings, sign-in, the account pages and the admin pages take their look from these.
    </p>

    <section
      aria-labelledby="sg-buttons"
      class="border-t border-line py-8 grid gap-5"
    >
      <h2
        id="sg-buttons"
        class="text-xl font-bold"
      >
        Buttons and links
      </h2>
      <div class="flex flex-wrap items-center gap-3">
        <UButton
          color="neutral"
          variant="solid"
        >
          Save changes
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
        >
          Cancel
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          disabled
        >
          Not available
        </UButton>
        <UButton
          color="error"
          variant="outline"
        >
          Delete account
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
        >
          Small button
        </UButton>
      </div>
      <p class="flex flex-wrap items-center gap-6">
        <NuxtLink
          to="/"
          class="look-link"
        >
          A text link
        </NuxtLink>
        <NuxtLink
          to="/"
          class="look-link look-link-danger"
        >
          Mark as cancelled
        </NuxtLink>
      </p>
    </section>

    <section
      aria-labelledby="sg-fields"
      class="border-t border-line py-8 grid gap-5"
    >
      <h2
        id="sg-fields"
        class="text-xl font-bold"
      >
        Text fields
      </h2>
      <div class="grid sm:grid-cols-2 gap-5 items-start">
        <UFormField label="Name">
          <UInput v-model="name" />
        </UFormField>
        <UFormField
          label="Email"
          help="Where the Wednesday email goes."
        >
          <UInput
            v-model="email"
            type="email"
            placeholder="you@example.com"
          />
        </UFormField>
        <UFormField
          label="Email to check"
          error="Enter a full email address, like name@example.com."
        >
          <UInput
            v-model="badEmail"
            type="email"
          />
        </UFormField>
        <UFormField
          label="Your area"
          help="Sets what you see first and what your email covers."
        >
          <USelect
            v-model="area"
            :items="areas"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField label="What's wrong with this listing">
        <UTextarea
          v-model="report"
          placeholder="The time, the venue, anything that looks off"
        />
      </UFormField>
    </section>

    <section
      aria-labelledby="sg-choices"
      class="border-t border-line py-8 grid gap-5"
    >
      <h2
        id="sg-choices"
        class="text-xl font-bold"
      >
        Choices
      </h2>
      <div class="grid sm:grid-cols-2 gap-5 items-start">
        <fieldset class="grid gap-2">
          <legend class="font-semibold mb-2">
            Kinds of event
          </legend>
          <UCheckbox
            model-value="indeterminate"
            label="Live music"
            description="3 of 17 genres"
          />
          <UCheckbox
            v-model="comedy"
            label="Comedy"
          />
          <UCheckbox
            v-model="openMic"
            label="Open mic"
          />
        </fieldset>
        <URadioGroup
          v-model="howOften"
          legend="How often"
          :items="howOftenChoices"
        />
      </div>
      <USwitch
        v-model="artistAlerts"
        label="Artist alerts"
        description="An email when an artist you follow adds a show near you."
      />
      <USwitch
        v-model="weeklyEmail"
        label="What's on around here"
        description="One email each Wednesday."
      />
    </section>

    <section
      aria-labelledby="sg-messages"
      class="border-t border-line py-8 grid gap-4"
    >
      <h2
        id="sg-messages"
        class="text-xl font-bold"
      >
        Messages
      </h2>
      <p class="border-l-4 border-ink bg-soft rounded-r-lg px-4 py-3">
        <strong class="font-semibold">Check your email.</strong> We sent a link to confirm your new address.
      </p>
      <p class="border-l-4 border-link bg-soft rounded-r-lg px-4 py-3">
        <strong class="font-semibold">Time not confirmed.</strong> The venue hasn't published a start time yet.
      </p>
      <p class="border-l-4 border-danger bg-soft rounded-r-lg px-4 py-3">
        <strong class="font-semibold">Cancelled.</strong> This show is no longer happening.
      </p>
      <div>
        <h3 class="text-2xl font-bold mb-1">
          Nothing matches yet
        </h3>
        <p class="text-mute mb-3">
          No jazz or comedy in Amherst this weekend.
        </p>
        <NuxtLink
          to="/"
          class="look-link"
        >
          Look at all of Pioneer Valley
        </NuxtLink>
      </div>
    </section>

    <section
      aria-labelledby="sg-posters"
      class="border-t border-line py-8 grid gap-4"
    >
      <h2
        id="sg-posters"
        class="text-xl font-bold"
      >
        Poster cards
      </h2>
      <p class="text-mute max-w-prose">
        The whole poster, never cropped. With no poster the title is set on the card, stepping down in size as it gets longer.
      </p>
      <div class="look-posters">
        <PosterCard
          v-for="event in posters"
          :key="event.id"
          :event="event"
        />
      </div>
    </section>

    <section
      aria-labelledby="sg-rows"
      class="border-t border-line py-8 grid gap-4"
    >
      <h2
        id="sg-rows"
        class="text-xl font-bold"
      >
        List rows
      </h2>
      <p class="text-mute max-w-prose">
        One line per event. The title is the link, and the whole row answers to it.
      </p>
      <div>
        <h3 class="look-day-line">
          Saturday 26 December
        </h3>
        <ul>
          <ListRow
            v-for="event in rows"
            :key="event.id"
            :event="event"
          />
        </ul>
      </div>
    </section>

    <!-- Shown below the desktop width only, as on the home page -->
    <section
      aria-labelledby="sg-phonebar"
      class="border-t border-line py-8 grid gap-4 lg:hidden"
    >
      <h2
        id="sg-phonebar"
        class="text-xl font-bold"
      >
        Phone filter bar
      </h2>
      <div class="relative border border-line pt-6 px-6">
        <PhoneFilterBar
          v-model:view-mode="shownAs"
          :venues="[]"
          :genres="[]"
          :genre-labels="{}"
          :total="12"
          :result-count="12"
          :loading="false"
        />
      </div>
    </section>

    <section
      aria-labelledby="sg-tables"
      class="border-t border-line py-8 grid gap-4"
    >
      <h2
        id="sg-tables"
        class="text-xl font-bold"
      >
        Tables
      </h2>
      <table class="w-full text-left text-[15px]">
        <thead>
          <tr class="border-b-2 border-ink text-mute text-sm">
            <th
              scope="col"
              class="py-2 pr-3 font-semibold"
            >
              Venue
            </th>
            <th
              scope="col"
              class="py-2 pr-3 font-semibold"
            >
              Last run
            </th>
            <th
              scope="col"
              class="py-2 pr-3 font-semibold"
            >
              Events found
            </th>
            <th
              scope="col"
              class="py-2 pr-3 font-semibold"
            >
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in scrapers"
            :key="row.venue"
            class="border-b border-line hover:bg-soft"
          >
            <th
              scope="row"
              class="py-2.5 pr-3 font-normal"
            >
              {{ row.venue }}
            </th>
            <td class="py-2.5 pr-3">
              {{ row.lastRun }}
            </td>
            <td class="py-2.5 pr-3">
              {{ row.found }}
            </td>
            <td
              class="py-2.5 pr-3 font-semibold"
              :class="row.ok ? '' : 'text-danger'"
            >
              {{ row.status }}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>
