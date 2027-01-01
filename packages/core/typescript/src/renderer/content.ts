import { assertSynchronous } from '../validation.js'
import { escapeHtml } from './html.js'

declare const brand: unique symbol
export interface Html {
  readonly [brand]: true
}

class Fragment implements Html {
  declare readonly [brand]: true
  readonly #markup: string

  constructor(markup: string) {
    this.#markup = markup
  }

  static serialize(value: HtmlContent) {
    if (typeof value === 'string') return escapeHtml(value)
    if (!(value instanceof Fragment)) {
      assertSynchronous(value, 'HTML content must be synchronous')
      throw new TypeError('Expected Html or a string')
    }

    return value.#markup
  }

  [Symbol.toPrimitive](): never {
    throw new TypeError('Use html.fragment to combine Html and text')
  }
}

export type HtmlContent = Html | string
export type Attributes = Readonly<
  Record<string, string | number | boolean | null | undefined>
>

export const serialize = Fragment.serialize

export function asHtml(content: HtmlContent): Html {
  return content instanceof Fragment
    ? content
    : new Fragment(serialize(content))
}

/** For markup already trusted by the application, including third-party renderers. */
export function raw(markup: string): Html {
  if (typeof markup !== 'string') throw new TypeError('Expected an HTML string')
  return new Fragment(markup)
}

export function join(children: readonly HtmlContent[], separator = ''): Html {
  return new Fragment(children.map(serialize).join(escapeHtml(separator)))
}

export function fragment(...children: HtmlContent[]): Html {
  return join(children)
}

export function isBlank(content: HtmlContent) {
  return serialize(content).trim().length === 0
}

function attributes(groups: readonly Attributes[]) {
  const values = new Map<string, { name: string; value: string | true }>()

  for (const group of groups) {
    assertSynchronous(group, 'HTML attributes must be synchronous')

    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      throw new TypeError('Expected HTML attributes')
    }

    for (const [name, input] of Object.entries(group)) {
      if (input === undefined || input === null || input === false) continue

      if (!/^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/.test(name)) {
        throw new TypeError('Invalid HTML attribute name: ' + name)
      }

      // HTML treats case variants as a single attribute, including href and src.
      const key = name.toLowerCase()
      const value = input === true ? true : String(input)
      const entry = values.get(key)

      if (!entry) {
        values.set(key, { name, value })
      } else if (key === 'class' && entry.value !== true && value !== true) {
        entry.value = [entry.value, value].filter(Boolean).join(' ')
      } else if (entry.value !== value) {
        throw new TypeError('Conflicting HTML attribute: ' + name)
      }
    }
  }

  return values.values()
}

export function mergeAttributes(
  base: Attributes,
  extra: Attributes
): Attributes {
  return Object.fromEntries(
    Array.from(attributes([base, extra]), ({ name, value }) => [name, value])
  )
}

function startTag(tag: string, attrs: Attributes) {
  if (!/^[a-zA-Z][a-zA-Z0-9:-]*$/.test(tag)) {
    throw new TypeError('Invalid HTML element name: ' + tag)
  }

  let result = '<' + tag

  for (const { name, value } of attributes([attrs])) {
    result += ' ' + name
    if (value !== true) result += '="' + escapeHtml(value) + '"'
  }

  return result
}

export function element(
  tag: string,
  attrs: Attributes,
  ...children: HtmlContent[]
): Html {
  return new Fragment(
    startTag(tag, attrs) +
      '>' +
      children.map(serialize).join('') +
      '</' +
      tag +
      '>'
  )
}

export function voidElement(
  tag: string,
  attrs: Attributes,
  xhtmlOut = false
): Html {
  return new Fragment(startTag(tag, attrs) + (xhtmlOut ? ' />' : '>'))
}
