<script setup lang="ts">
useSeoMeta({
  title: 'Privacy policy - AroundHere.live',
  description: 'How AroundHere.live handles your data',
})
</script>

<template>
  <div class="mx-auto max-w-2xl py-4 text-ink sm:py-8">
    <h1 class="font-display text-3xl font-bold leading-tight sm:text-4xl">
      Privacy policy
    </h1>

    <div class="mt-4 space-y-10">
      <p class="text-lg">
        We keep this simple. We collect only what we need to make the app work, and we don't sell your information to anyone.
      </p>

      <section>
        <h2 class="mb-2 text-2xl font-bold">
          What we collect
        </h2>
        <ul class="list-disc space-y-2 pl-5">
          <li><strong>Email address</strong>: to sign you in and send your emails</li>
          <li><strong>Name and password</strong>: only if you add them. Passwords are stored in a form we can't read.</li>
          <li><strong>What you do here</strong>: events you save or submit, and venues you claim</li>
          <li><strong>What you like</strong>: artists, venues, and kinds of music and events you choose</li>
          <li><strong>Your area</strong>, and any others you include: so we can show you relevant local events</li>
          <li><strong>Your own words</strong>: if you describe what you like, we use it to choose picks for you</li>
          <li><strong>Chat conversations</strong>: when you use the AI assistant, we log conversations to manage costs and improve the service. These logs are not linked to your account.</li>
          <li><strong>IP address</strong>: for rate limiting and to open the site on an area near you</li>
        </ul>
      </section>

      <section>
        <h2 class="mb-2 text-2xl font-bold">
          How we use it
        </h2>
        <ul class="list-disc space-y-2 pl-5">
          <li>Emailing you links to sign in</li>
          <li>Emailing you when an artist you follow announces a show around your area, unless you turn that off</li>
          <li>Sending a weekly email of local events and picks chosen from what you like (it starts switched on, and you can turn it off any time)</li>
          <li>Showing you events in your area</li>
          <li>Improving the app based on how it's used</li>
        </ul>
      </section>

      <section>
        <h2 class="mb-2 text-2xl font-bold">
          What we don't do
        </h2>
        <ul class="list-disc space-y-2 pl-5">
          <li>We don't sell your data to anyone</li>
          <li>We don't share your information with advertisers</li>
          <li>We don't track you across other websites</li>
        </ul>
      </section>

      <section>
        <h2 class="mb-2 text-2xl font-bold">
          Third-party services
        </h2>
        <p class="mb-3">
          We use a few services to make the app work:
        </p>
        <ul class="list-disc space-y-2 pl-5">
          <li><strong>Google Analytics</strong>: helps us understand how people use the site (via Google Tag Manager)</li>
          <li><strong>Google sign-in</strong>: signs you in, if you choose it</li>
          <li><strong>Resend</strong>: delivers our emails</li>
          <li><strong>Anthropic (Claude)</strong>: powers the AI chat and recommendations</li>
          <li><strong>OpenAI</strong>: turns what you've told us you like into a form we can compare with events, to choose your picks</li>
          <li><strong>Cloudflare</strong>: carries traffic to and from the site, and tells us roughly where you are from your IP address</li>
        </ul>
      </section>

      <section>
        <h2 class="mb-2 text-2xl font-bold">
          Your choices
        </h2>
        <ul class="list-disc space-y-2 pl-5">
          <li>
            You can change or turn off your emails in <NuxtLink
              to="/account/email"
              class="look-link"
            >your account</NuxtLink>
          </li>
          <li>You can unfollow artists and venues whenever you want</li>
          <li>
            If you want your account deleted, <NuxtLink
              to="/contact"
              class="look-link"
            >contact us</NuxtLink>
          </li>
        </ul>
      </section>

      <section>
        <h2 class="mb-2 text-2xl font-bold">
          Questions or suggestions?
        </h2>
        <p>
          If you have questions about how we handle your data, or think we could do it better, <NuxtLink
            to="/contact"
            class="look-link"
          >get in touch</NuxtLink>.
        </p>
      </section>

      <p class="border-t border-line pt-4 text-sm text-mute">
        Last updated: December 2026
      </p>
    </div>
  </div>
</template>
