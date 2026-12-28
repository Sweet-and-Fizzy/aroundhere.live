<script setup lang="ts">
// The narrow column of an artist page: their songs, where they have been
// written about, and what following them does by email.
interface Review {
  review: {
    id: string
    title: string
    url: string
    publishedAt?: string | null
    source: { name: string }
  }
}

defineProps<{
  artistName: string
  spotifyId?: string | null
  reviews: Review[]
  /** Show the email note: hidden once the visitor follows */
  showNote: boolean
  following: boolean
}>()
defineEmits<{ follow: [] }>()

const published = (date: string) =>
  new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

const isWebAddress = (url: string) => /^https?:\/\//i.test(url)
</script>

<template>
  <div class="space-y-6">
    <SpotifyPlayerCard
      :spotify-id="spotifyId"
      :artist-name="artistName"
    />

    <div v-if="reviews.some(r => isWebAddress(r.review.url))">
      <h2 class="font-semibold text-ink">
        Written about in
      </h2>
      <ul class="mt-2 space-y-3">
        <template
          v-for="r in reviews"
          :key="r.review.id"
        >
          <li v-if="isWebAddress(r.review.url)">
            <a
              :href="r.review.url"
              target="_blank"
              rel="noopener noreferrer"
              class="look-link font-normal"
            >{{ r.review.title }}</a>
            <p class="text-sm text-mute">
              {{ r.review.publishedAt ? `${r.review.source.name}, ${published(r.review.publishedAt)}` : r.review.source.name }}
            </p>
          </li>
        </template>
      </ul>
    </div>

    <FollowEmailNote
      v-if="showNote"
      kind="artist"
      follow-label="Follow"
      :loading="following"
      @follow="$emit('follow')"
    />
  </div>
</template>
