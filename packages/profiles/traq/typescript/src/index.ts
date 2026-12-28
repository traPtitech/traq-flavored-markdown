import { Grammar, type Plugin } from '@traq-flavored-markdown/sdk'

import { commonmark, minimal, v1 } from './generated/recipes.js'

export { commonmark, minimal, v1 }

export { ast } from './ast.js'

export function grammarOf(...plugins: readonly Plugin[]): Grammar {
  return Grammar.of(v1.order, ...plugins)
}
