import type { GrammarRecipe } from '@traq-flavored-markdown/sdk'

import recipe from '../../go/v1.json' with { type: 'json' }

/** The traQ v1 grammar recipe. */
export const v1: GrammarRecipe = {
  plugins: recipe.plugins,
  before: recipe.before as GrammarRecipe['before']
}
