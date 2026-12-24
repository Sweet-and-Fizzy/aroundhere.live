// A signed-in account with no area is led to "Choose your area" from any page
// but the few listed in shared/utils/chooseArea.ts, which keep settings and
// sign out within reach. The decision is areaGateTarget there.
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return

  const { loggedIn } = useUserSession()
  const target = await areaGateTarget({
    loggedIn: loggedIn.value,
    path: to.path,
    fullPath: to.fullPath,
    needsArea: useAccountArea().needsArea,
  })
  if (target) return navigateTo(target)
})
