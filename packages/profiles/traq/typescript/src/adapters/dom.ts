import type { HtmlSerializer } from '@traq-flavored-markdown/core/renderer'
import {
  type Synchronous,
  assertSynchronous
} from '@traq-flavored-markdown/core/validation'

import {
  type MountHook,
  type MountTarget,
  type MountedContent,
  mount
} from './mount.js'

export interface HtmlPolicy<T> {
  createHTML(input: string): Synchronous<T>
}

export interface RenderedContent<T = string> {
  readonly html: T
  readonly key?: string
  mount(element: MountTarget): MountedContent
}

export interface DomSerializer<T = string> extends HtmlSerializer<
  RenderedContent<T>
> {
  onMount(callback: MountHook): DomSerializer<T>
}

export function trustedHTML<T>(
  policy: HtmlPolicy<T>
): HtmlSerializer<Synchronous<T>> {
  return markup => {
    const value = policy.createHTML(markup)
    assertSynchronous(value, 'HTML policies must be synchronous')
    return value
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
