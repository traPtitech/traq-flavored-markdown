import type { Plugin } from '@traq-flavored-markdown/core'

import type { GrammarConfiguration } from '../generated/protocol.js'
import { MarkdownError } from './errors.js'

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
    const selected = new Map<string, string | undefined>()

    for (const [index, selection] of plugins.entries()) {
      const plugin = selection?.plugin
      const variant = selection?.variant

      if (typeof plugin !== 'string' || !plugin) {
        throw new MarkdownError(
          {
            code: 'invalid_grammar',
            path: `$.plugins[${index}]`,
            message: 'Expected a plugin key'
          },
          'of'
        )
      }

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

  with({ plugin, variant }: Plugin): Grammar {
    if (
      this.#plugins.has(plugin) &&
      (variant === undefined || this.#plugins.get(plugin) === variant)
    ) {
      return this
    }

    return new Grammar(this.order, new Map(this.#plugins).set(plugin, variant))
  }

  without({ plugin }: Plugin): Grammar {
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
