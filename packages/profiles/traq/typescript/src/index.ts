import { Grammar, type Plugin } from '@traq-flavored-markdown/sdk'

import { v1 } from './generated/recipe.js'

export { v1 }

export { ast } from './ast.js'

export function grammarOf(...plugins: readonly Plugin[]): Grammar {
  return Grammar.of(v1.order, ...plugins)
}
