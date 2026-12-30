/** Copies an address and says so; if the browser won't, shows it to copy by hand */
export function useCopyLink() {
  const toast = useToast()
  return async function copyLink(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url)
      toast.add({ title: 'Link copied', color: 'success' })
    } catch {
      toast.add({ title: 'Could not copy the link', description: url, color: 'error' })
    }
  }
}
