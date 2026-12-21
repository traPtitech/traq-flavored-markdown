import type {
  GrammarConfiguration,
  GrammarEdit,
  GrammarRecipe
} from '../generated/protocol.js'

/** Each edit creates a new grammar that can be compiled independently. */
export class Grammar {
  readonly #configuration: GrammarConfiguration

  constructor(
    recipe: GrammarRecipe = { plugins: [], before: [] },
    edits: GrammarEdit[] = []
  ) {
    this.#configuration = structuredClone({ recipe, edits })
    Object.freeze(this)
  }

  configuration(): GrammarConfiguration {
    return structuredClone(this.#configuration)
  }

  #with(edit: GrammarEdit): Grammar {
    const { recipe, edits } = this.#configuration
    return new Grammar(recipe, [...edits, edit])
  }

  withPlugin(plugin: string): Grammar {
    return this.#with({ type: 'addPlugin', plugin })
  }

  withoutPlugin(plugin: string): Grammar {
    return this.#with({ type: 'removePlugin', plugin })
  }

  withRuleBefore(rule: number, anchor: number): Grammar {
    return this.#with({ type: 'moveRuleBefore', rule, anchor })
  }

  withRuleOrder(order: readonly number[]): Grammar {
    return this.#with({ type: 'setRuleOrder', order: [...order] })
  }
}
