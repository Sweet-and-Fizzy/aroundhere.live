/**
 * Whether the signed-in account still has to choose its area. The decision,
 * including what happens when the check fails, is resolveNeedsArea in
 * shared/utils/chooseArea.ts.
 */
export function useAccountArea() {
  const { user } = useUserSession()
  const settledFor = useState<string | null>('account-area-settled', () => null)

  async function needsArea(): Promise<boolean> {
    const result = await resolveNeedsArea({
      userId: user.value?.id as string | undefined,
      settledFor: settledFor.value,
      ask: async () => (await $fetch('/api/auth/me')).needsArea,
    })
    settledFor.value = result.settledFor
    return result.needsArea
  }

  function markChosen() {
    settledFor.value = (user.value?.id as string | undefined) ?? null
  }

  return { needsArea, markChosen }
}
