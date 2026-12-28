// A provider may keep its promise alive after the originating document closes.
export function observe<T>(
  result: Promise<T>,
  signal: AbortSignal,
  callbacks: { ready(value: T): void; fail(error: unknown): void } | undefined
) {
  const release = () => {
    callbacks = undefined
  }

  if (signal.aborted) release()
  else {
    signal.addEventListener('abort', release, { once: true })
  }

  void result
    .then(value => callbacks?.ready(value))
    .catch(error => callbacks?.fail(error))
    .finally(() => {
      signal.removeEventListener('abort', release)
      release()
    })
}
