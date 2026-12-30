<script setup lang="ts">
type FavoriteType = 'artist' | 'venue' | 'genre'

const props = defineProps<{
  type: FavoriteType
  id: string
  name: string
  slug?: string
  size?: 'sm' | 'md' | 'lg'
  // The new look: an outlined "Follow" that becomes "Following"
  labelled?: boolean
}>()

const route = useRoute()
const { requestSignIn } = useSignInAction()

const { loggedIn } = useUserSession()
const {
  isArtistFavorited,
  isVenueFavorited,
  isGenreFavorited,
  toggleArtist,
  toggleVenue,
  toggleGenre,
} = useFavorites()

const toggling = ref(false)

const isFavorited = computed(() => {
  switch (props.type) {
    case 'artist':
      return isArtistFavorited(props.id)
    case 'venue':
      return isVenueFavorited(props.id)
    case 'genre':
      return isGenreFavorited(props.id)
    default:
      return false
  }
})

const sizeClasses = computed(() => {
  switch (props.size) {
    case 'sm':
      return 'w-4 h-4'
    case 'lg':
      return 'w-6 h-6'
    default:
      return 'w-5 h-5'
  }
})

const buttonSizeClasses = computed(() => {
  switch (props.size) {
    case 'sm':
      return 'p-1'
    case 'lg':
      return 'p-2'
    default:
      return 'p-1.5'
  }
})

async function handleClick() {
  if (!loggedIn.value) {
    // Sign in, then back here with it done; a genre just comes back here
    if (props.type === 'genre') {
      navigateTo(`/login?redirect=${encodeURIComponent(route.fullPath)}`)
    } else {
      requestSignIn({ kind: props.type === 'artist' ? 'follow-artist' : 'add-venue', id: props.id, name: props.name, slug: props.slug })
    }
    return
  }

  toggling.value = true

  try {
    switch (props.type) {
      case 'artist':
        await toggleArtist({
          id: props.id,
          name: props.name,
          slug: props.slug || props.id,
        })
        break
      case 'venue':
        await toggleVenue({
          id: props.id,
          name: props.name,
          slug: props.slug || props.id,
        })
        break
      case 'genre':
        await toggleGenre(props.id)
        break
    }
  } finally {
    toggling.value = false
  }
}

const tooltipText = computed(() => {
  if (!loggedIn.value) {
    return `Sign in to save ${props.name}`
  }
  if (isFavorited.value) {
    return `Remove ${props.name} from your ${props.type === 'venue' ? 'venues' : 'favorites'}`
  }
  return `Add ${props.name} to your ${props.type === 'venue' ? 'venues' : 'favorites'}`
})
</script>

<template>
  <UButton
    v-if="labelled"
    color="neutral"
    variant="outline"
    :icon="isFavorited ? 'i-heroicons-check' : 'i-heroicons-plus'"
    :aria-label="isFavorited ? `Following ${name}` : `Follow ${name}`"
    :loading="toggling"
    class="shrink-0"
    @click.prevent.stop="handleClick"
  >
    {{ isFavorited ? 'Following' : 'Follow' }}
  </UButton>
  <UTooltip
    v-else
    :text="tooltipText"
  >
    <button
      type="button"
      class="look-heart"
      :class="buttonSizeClasses"
      :aria-label="tooltipText"
      :aria-pressed="loggedIn ? isFavorited : undefined"
      :disabled="toggling"
      @click.prevent.stop="handleClick"
    >
      <UIcon
        :name="isFavorited ? 'i-heroicons-heart-solid' : 'i-heroicons-heart'"
        :class="[sizeClasses, toggling && 'animate-pulse']"
      />
    </button>
  </UTooltip>
</template>

<style scoped>
/* The text colour at rest (ink, or white on a dark header), a yellow circle
   when pointed at, filled red once saved */
.look-heart {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 9999px;
  background: none;
  color: inherit;
  line-height: 0;
  cursor: pointer;
  transition: background-color 0.14s;
}

.look-heart:hover {
  background: var(--look-marker);
  color: var(--look-on-marker);
}

.look-heart[aria-pressed="true"] {
  color: #eb3200;
}

.look-heart:disabled {
  cursor: wait;
}
</style>
