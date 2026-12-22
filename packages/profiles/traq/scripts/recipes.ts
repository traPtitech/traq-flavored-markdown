interface Selection {
  readonly plugin: string
  readonly variant?: string | undefined
}

interface Recipe {
  readonly order: string
  readonly plugins: readonly Selection[]
}

interface RecipeChanges {
  readonly order: string
  readonly with?: readonly Selection[]
  readonly without?: readonly string[]
}

/** Preserve inherited positions and append new plugins in declaration order. */
export function deriveRecipe(base: Recipe, changes: RecipeChanges): Recipe {
  const selected = new Map<string, string | undefined>()

  for (const { plugin, variant } of base.plugins) {
    if (selected.has(plugin)) {
      throw new Error(`Duplicate plugin ${plugin} in ${base.order}`)
    }

    selected.set(plugin, variant)
  }

  const changed = new Set<string>()
  const checkOnce = (plugin: string) => {
    if (changed.has(plugin)) {
      throw new Error(`Duplicate change for ${plugin} in ${changes.order}`)
    }

    changed.add(plugin)
  }

  for (const plugin of changes.without ?? []) {
    checkOnce(plugin)

    if (!selected.delete(plugin)) {
      throw new Error(
        `Cannot remove unknown plugin ${plugin} in ${changes.order}`
      )
    }
  }

  for (const { plugin, variant } of changes.with ?? []) {
    checkOnce(plugin)
    selected.set(plugin, variant ?? selected.get(plugin))
  }

  return {
    order: changes.order,
    plugins: Array.from(selected, ([plugin, variant]) =>
      variant === undefined ? { plugin } : { plugin, variant }
    )
  }
}
