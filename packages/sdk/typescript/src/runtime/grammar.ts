import type { Plugin } from '@traq-flavored-markdown/core'

import type { GrammarConfiguration } from '../generated/protocol.js'
import { MarkdownError } from './errors.js'

function isGrammarKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.isWellFormed()
}

function validateOrder(order: string) {
  if (!isGrammarKey(order)) {
    throw new MarkdownError({
      code: 'invalid_grammar',
      path: '$.order',
      message: 'Expected a rule order'
    })
  }
}

function readSelection(selection: Plugin, operation: string, path: string) {
  const plugin = selection?.plugin
  const variant = selection?.variant

  if (
    !isGrammarKey(plugin) ||
    (variant !== undefined && !isGrammarKey(variant))
  ) {
    throw new MarkdownError(
      {
        code: 'invalid_grammar',
        path,
        message: 'Expected nonempty Unicode plugin and variant keys'
      },
      operation
    )
  }

  return { plugin, variant }
}

/** A selection and its profile's rule order, independent of any runtime. */
export class Grammar {
  readonly #plugins: ReadonlyMap<string, string | undefined>
  readonly order: string

  private constructor(
    order: string,
    plugins: ReadonlyMap<string, string | undefined>
  ) {
    this.order = order
    this.#plugins = plugins
    Object.freeze(this)
  }

  static of(order: string, ...plugins: readonly Plugin[]): Grammar {
    validateOrder(order)
    const selected = new Map<string, string | undefined>()

    for (const [index, selection] of plugins.entries()) {
      const { plugin, variant } = readSelection(
        selection,
        'of',
        `$.plugins[${index}]`
      )

      const current = selected.get(plugin)
      if (
        current !== undefined &&
        variant !== undefined &&
        current !== variant
      ) {
        throw new MarkdownError(
          {
            code: 'invalid_grammar',
            path: `$.plugins[${index}]`,
            message: `Conflicting variants for ${plugin}`
          },
          'of'
        )
      }

      selected.set(plugin, variant ?? current)
    }

    return new Grammar(order, selected)
  }

  withOrder(order: string): Grammar {
    validateOrder(order)
    return order === this.order ? this : new Grammar(order, this.#plugins)
  }

  with(selection: Plugin): Grammar {
    const { plugin, variant } = readSelection(selection, 'with', '$.plugin')

    if (
      this.#plugins.has(plugin) &&
      (variant === undefined || this.#plugins.get(plugin) === variant)
    ) {
      return this
    }

    return new Grammar(this.order, new Map(this.#plugins).set(plugin, variant))
  }

  without(selection: Plugin): Grammar {
    const { plugin } = readSelection(selection, 'without', '$.plugin')

    if (!this.#plugins.has(plugin)) return this

    const selected = new Map(this.#plugins)
    selected.delete(plugin)
    return new Grammar(this.order, selected)
  }

  configuration(): GrammarConfiguration {
    const plugins = [...this.#plugins.keys()].sort().map(plugin => {
      const variant = this.#plugins.get(plugin)
      return variant === undefined ? { plugin } : { plugin, variant }
    })

    return { order: this.order, plugins }
  }
}
