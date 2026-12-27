import { savedEventsAddress } from '~/lib/eventFilters'

export default defineNuxtRouteMiddleware((to) => {
  const address = savedEventsAddress(to.query)
  if (address) return navigateTo(address, { replace: true })
})
