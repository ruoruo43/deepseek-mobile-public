/** The idle timer is reset by actual received bytes, including keep-alive comments. */
export function requestDeadline(parent: AbortSignal | undefined, milliseconds: number) {
  const controller = new AbortController()
  const cancel = () => controller.abort(parent?.reason)
  let timer: ReturnType<typeof setTimeout> | undefined
  const refresh = () => {
    clearTimeout(timer)
    if (!controller.signal.aborted) {
      timer = setTimeout(() => {
        controller.abort(new DOMException('Request timed out', 'TimeoutError'))
      }, milliseconds)
    }
  }
  if (parent?.aborted) {
    cancel()
  } else {
    parent?.addEventListener('abort', cancel, { once: true })
  }
  refresh()
  return {
    signal: controller.signal,
    refresh,
    dispose() {
      clearTimeout(timer)
      parent?.removeEventListener('abort', cancel)
    },
  }
}
