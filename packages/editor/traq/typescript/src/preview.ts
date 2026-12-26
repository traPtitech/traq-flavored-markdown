import type { DefinedNode, NodeDefinition } from '@traq-flavored-markdown/core'
import type { InlinePreviewEditing } from '@traq-flavored-markdown/editor-core'
import {
  type Node,
  definitions,
  schema
} from '@traq-flavored-markdown/profile-traq/nodes'

export type Preview =
  | { readonly kind: 'source' }
  | { readonly kind: 'style'; readonly style: string }
  | {
      readonly kind: 'rendered-inline'
      readonly editing?: InlinePreviewEditing
    }

const source = Object.freeze({ kind: 'source' } as const)
const inline = Object.freeze({ kind: 'rendered-inline' } as const)

export const preview = Object.freeze({
  source: () => source,
  mark(name: string) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) {
      throw new TypeError('Expected a preview class name')
    }

    return Object.freeze({ kind: 'style', style: name } as const)
  },
  inline(editing?: InlinePreviewEditing) {
    if (!editing) return inline

    return Object.freeze({
      kind: 'rendered-inline' as const,
      editing: Object.freeze({ ...editing })
    })
  }
})

export interface PreviewHandlers {
  replace<D extends NodeDefinition>(
    definition: D,
    handler: (node: DefinedNode<D>) => Preview
  ): void
}

export type PreviewPlugin = (handlers: PreviewHandlers) => void

const defaults = new Map<string, Preview>([
  [definitions.Strong.kind, preview.mark('strong')],
  [definitions.Emphasis.kind, preview.mark('emphasis')],
  [definitions.Strikethrough.kind, preview.mark('strike')],
  [definitions.Mark.kind, preview.mark('highlight')],
  [definitions.Spoiler.kind, preview.mark('spoiler')],
  [definitions.Image.kind, preview.inline()],
  [
    definitions.Stamp.kind,
    preview.inline({
      revealOnArrow: 'from-boundary',
      deleteBackward: 'delete-grapheme'
    })
  ]
])

export function configurePreviews(configure?: PreviewPlugin) {
  const overrides = new Map<string, (node: Node) => Preview>()
  let open = true

  const handlers: PreviewHandlers = {
    replace<D extends NodeDefinition>(
      definition: D,
      handler: (node: DefinedNode<D>) => Preview
    ) {
      if (!open) throw new TypeError('Preview configuration has finished')

      if (!schema.hasDefinition(definition)) {
        throw new TypeError('Unknown preview definition: ' + definition.kind)
      }

      if (definition.structure.role !== 'inline') {
        throw new TypeError('Expected an inline node: ' + definition.kind)
      }

      overrides.set(definition.kind, node => handler(node as DefinedNode<D>))
    }
  }

  try {
    configure?.(Object.freeze(handlers))
  } finally {
    open = false
  }

  return (node: Node) => {
    const override = overrides.get(node.kind)
    return override ? override(node) : defaults.get(node.kind)
  }
}
