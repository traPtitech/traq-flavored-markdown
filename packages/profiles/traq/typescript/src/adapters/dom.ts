import type { HtmlSerializer } from '@traq-flavored-markdown/core/renderer'

export interface HtmlPolicy<T> {
  createHTML(input: string): T
}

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

export interface RenderedContent<T = string> {
  readonly html: T
  readonly key?: string
  mount(element: MountTarget): MountedContent
}

export type MountHook = (
  element: MountTarget
) => void | (() => void) | MountedContent

export interface DomSerializer<T = string> extends HtmlSerializer<
  RenderedContent<T>
> {
  onMount(callback: MountHook): DomSerializer<T>
}

export function trustedHTML<T>(policy: HtmlPolicy<T>): HtmlSerializer<T> {
  return markup => policy.createHTML(markup)
}

// The host owns one mount even when the next view uses a different serializer.
const current = new WeakMap<Host, MountedContent>()
const changing = new WeakSet<Host>()

function mount(
  host: MountTarget,
  value: unknown,
  hooks: readonly MountHook[]
): MountedContent {
  if (changing.has(host)) {
    throw new Error('Cannot remount a host while it is changing')
  }

  const cleanups: Array<() => void> = []

  function release() {
    if (current.get(host) !== handle) return
    current.delete(host)

    const errors: unknown[] = []

    for (const cleanup of cleanups.reverse()) {
      try {
        cleanup()
      } catch (error) {
        errors.push(error)
      }
    }

    cleanups.length = 0
    host.replaceChildren()
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Mount cleanup failed')
  }

  const handle = {
    dispose() {
      if (current.get(host) !== handle) return
      changing.add(host)

      try {
        release()
      } finally {
        changing.delete(host)
      }
    }
  }

  current.get(host)?.dispose()
  changing.add(host)

  try {
    // Preserve a TrustedHTML value all the way to the browser's checked setter.
    const target: Host = host
    target.innerHTML = value
    current.set(host, handle)

    for (const hook of hooks) {
      const cleanup = hook(host)
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      else if (cleanup) cleanups.push(() => cleanup.dispose())
    }

    return handle
  } catch (error) {
    try {
      release()
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Mount and cleanup failed',
        { cause: cleanupError }
      )
    }

    throw error
  } finally {
    changing.delete(host)
  }
}

let nextId = 0

function reuseKey(prefix: string, markup: string, html: unknown) {
  const key = prefix + markup.length + ':' + markup
  if (html === markup) return key

  const { trustedTypes } = globalThis as {
    trustedTypes?: { isHTML(value: unknown): boolean }
  }
  if (typeof html !== 'string' && !trustedTypes?.isHTML(html)) return

  // Compare the policy's result too. Keep the original object for the checked setter.
  const result = String(html)
  return result === markup ? key : key + ':' + result
}

function serializer<T>(
  convert: HtmlSerializer<T>,
  hooks: readonly MountHook[]
): DomSerializer<T> {
  const prefix = String(++nextId) + ':'

  const render = (markup: string): RenderedContent<T> => {
    const html = convert(markup)
    const key = reuseKey(prefix, markup, html)

    return Object.freeze({
      html,
      ...(key === undefined ? {} : { key }),
      mount: (element: MountTarget) => mount(element, html, hooks)
    })
  }

  return Object.freeze(
    Object.assign(render, {
      onMount: (hook: MountHook) => serializer(convert, [...hooks, hook])
    })
  )
}

export function dom(): DomSerializer
export function dom<T>(options: { policy: HtmlPolicy<T> }): DomSerializer<T>
export function dom<T>(options?: { policy: HtmlPolicy<T> }) {
  return options
    ? serializer(trustedHTML(options.policy), [])
    : serializer(markup => markup, [])
}
