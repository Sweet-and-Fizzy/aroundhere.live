<script setup lang="ts">
// What an account page shows until the account's settings have loaded
defineProps<{ failed: boolean }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <p
    v-if="failed"
    role="alert"
    class="mt-6 text-danger"
  >
    Your settings didn't load. <button
      type="button"
      class="look-link"
      @click="$emit('retry')"
    >
      Try again
    </button>
  </p>
  <div
    v-else
    class="mt-6 space-y-4"
    aria-hidden="true"
  >
    <div
      v-for="i in 3"
      :key="i"
      class="h-20 animate-pulse rounded-lg bg-soft motion-reduce:animate-none"
    />
  </div>
</template>
