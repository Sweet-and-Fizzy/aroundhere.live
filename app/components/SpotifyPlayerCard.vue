<script setup lang="ts">
// Spotify's own player for the artist: their top songs, playable in the page.
// Shown at once on a soft box, so it never waits on a load event the page
// may have missed before it came alive.
interface Props {
  spotifyId: string | null | undefined
  artistName: string
}

const props = defineProps<Props>()

const embedUrl = computed(() => {
  if (!props.spotifyId) return null
  return `https://open.spotify.com/embed/artist/${encodeURIComponent(props.spotifyId)}?utm_source=generator&theme=0`
})
</script>

<template>
  <div
    v-if="embedUrl"
    class="relative h-[352px] w-full overflow-hidden rounded-xl bg-soft"
  >
    <iframe
      :title="`${artistName} on Spotify`"
      :src="embedUrl"
      width="100%"
      height="352"
      frameborder="0"
      allowfullscreen
      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      loading="lazy"
      class="rounded-xl"
    />
  </div>
</template>
