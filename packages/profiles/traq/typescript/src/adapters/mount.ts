import { assertSynchronous } from '@traq-flavored-markdown/core/validation'

// Keep DOM types local to consumers that have them, including when building in a worker.
interface Host {
  innerHTML: unknown
  replaceChildren(): void
  querySelectorAll(selector: string): ArrayLike<unknown>
}

export type MountTarget = typeof globalThis extends {
  HTMLElement: { prototype: infer E extends Host }
}
  ? E
  : Host

export interface MountedContent {
  dispose(): void
}

export type MountHook = (
  element: MountTarget
) => void | (() => void) | MountedContent

type Cleanup = () => void

// A host has a single owner even when it switches serializers.
const active = new WeakMap<Host, Cleanup[]>()
const changing = new WeakSet<Host>()

function change<T>(host: MountTarget, action: () => T): T {
  if (changing.has(host)) {
    throw new Error('Cannot remount a host while it is changing')
  }

  changing.add(host)

  try {
    return action()
  } finally {
    changing.delete(host)
  }
}

function release(cleanups: Cleanup[]) {
  const errors: unknown[] = []

  for (const cleanup of cleanups.reverse()) {
    try {
      assertSynchronous(cleanup(), 'Mount cleanup must be synchronous')
    } catch (error) {
      errors.push(error)
    }
  }

  cleanups.length = 0
  return errors
}

function fail(errors: unknown[]): never {
  if (errors.length === 1) throw errors[0]

  throw new AggregateError(errors, 'Mount cleanup failed', { cause: errors[0] })
}

function unmount(host: MountTarget) {
  const cleanups = active.get(host)
  if (!cleanups) return

  active.delete(host)
  const errors = release(cleanups)
  if (errors.length) fail(errors)
}

function runHook(hook: MountHook, host: MountTarget): Cleanup | undefined {
  const result = hook(host)
  assertSynchronous(result, 'Mount hooks must be synchronous')

  if (result === undefined) return
  if (typeof result === 'function') return result
  if (result && typeof result.dispose === 'function') {
    return () => result.dispose()
  }

  throw new TypeError('Expected a cleanup function or a disposable mount')
}

export function mount(
  host: MountTarget,
  value: unknown,
  hooks: readonly MountHook[]
): MountedContent {
  return change(host, () => {
    unmount(host)

    // Keep the original TrustedHTML object for the browser's checked setter.
    const target: Host = host
    target.innerHTML = value
    const cleanups: Cleanup[] = [() => host.replaceChildren()]

    try {
      for (const hook of hooks) {
        const cleanup = runHook(hook, host)
        if (cleanup) cleanups.push(cleanup)
      }
    } catch (error) {
      fail([error, ...release(cleanups)])
    }

    active.set(host, cleanups)

    return Object.freeze({
      dispose() {
        if (active.get(host) !== cleanups) return
        change(host, () => unmount(host))
      }
    })
  })
}
