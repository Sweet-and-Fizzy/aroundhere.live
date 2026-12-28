<script setup lang="ts">
import { oldAccountAddress } from '~/lib/accountArea'

// Moved into the account area; the address stays for old links
definePageMeta({
  redirect: to => oldAccountAddress('/my-events', to.query)!,
})
</script>

<template>
  <div />
</template>
