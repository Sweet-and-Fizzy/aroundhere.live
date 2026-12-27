// The chat panel that "Ask a question" in the phone menu opens, on any page
export function useChatPanel() {
  const open = useState('chatPanelOpen', () => false)
  return { open }
}
