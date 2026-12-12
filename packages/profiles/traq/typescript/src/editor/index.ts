import { createEditingAnalyzer } from '@traq-flavored-markdown/sdk/editor'

import { type NodeVariant, names } from '../nodes.js'

export { describeSource, isLiteralSource } from './source.js'

export const analyzeForEditing = createEditingAnalyzer<NodeVariant>({
  role(node) {
    switch (node.kind) {
      case names.Blockquote:
        return 'quote'
      case names.ListItem:
        return 'list'
      case names.CodeBlock:
      case names.BlockMath:
        return 'literal'
    }
  },
  quotePrefix: '> ',
  listMarkers(marker) {
    const ordered = /^(\d+)([.)])$/.exec(marker)
    if (!ordered) return { next: marker, child: marker }

    return {
      next: `${Math.min(999999999, Number(ordered[1]) + 1)}${ordered[2]}`,
      child: `1${ordered[2]}`
    }
  }
})
