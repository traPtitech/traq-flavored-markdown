// A provider can retain its promise after the editor has released the request.
export function takeUntilAbort<T>(signal: AbortSignal, value: T | undefined) {
  function release() {
    value = undefined
  }

  if (signal.aborted) release()
  else {
    signal.addEventListener('abort', release, { once: true })
  }

  return () => {
    const current = value
    signal.removeEventListener('abort', release)
    release()
    return signal.aborted ? undefined : current
  }
}

export function observe<T>(
  result: Promise<T>,
  signal: AbortSignal,
  callbacks: { ready(value: T): void; fail(error: unknown): void }
) {
  const take = takeUntilAbort(signal, callbacks)

  void result.then(
    value => {
      const active = take()
      if (!active) return

      try {
        active.ready(value)
      } catch (error) {
        active.fail(error)
      }
    },
    error => take()?.fail(error)
  )
}
