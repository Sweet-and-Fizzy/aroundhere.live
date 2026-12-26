// The list previews the row under the pointer. Moving down the list crosses
// many rows, so a row is previewed only once the pointer settles on it,
// and a little sooner when a preview is already open
export function peekIntent<T>(opts: {
  firstDelay: number
  switchDelay: number
  onChange: (value: T | null) => void
  key?: (value: T) => unknown
}) {
  const key = opts.key ?? ((v: T) => v)
  let current: T | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function stop() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function want(value: T | null) {
    stop()
    if (value === null) {
      if (current !== null) {
        current = null
        opts.onChange(null)
      }
      return
    }
    if (current !== null && key(current) === key(value)) return
    timer = setTimeout(() => {
      timer = null
      current = value
      opts.onChange(value)
    }, current === null ? opts.firstDelay : opts.switchDelay)
  }

  return { want, stop }
}
