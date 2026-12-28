import type { DefinedNode, NodeDefinition } from '@traq-flavored-markdown/core'
import type {
  InlinePreviewEditing,
  SourcePreview
} from '@traq-flavored-markdown/editor-core'
import {
  type Node,
  definitions,
  schema
} from '@traq-flavored-markdown/profile-traq/nodes'

export type Preview = { readonly kind: 'source' } | SourcePreview

const source = Object.freeze({ kind: 'source' } as const)
const block = Object.freeze({ kind: 'rendered-block' } as const)
const inline = Object.freeze({ kind: 'rendered-inline' } as const)

export const preview = Object.freeze({
  source: () => source,
  block: () => block,
  mark({
    className,
    revealWhenActive = false
  }: {
    className: string
    revealWhenActive?: boolean
  }) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(className)) {
      throw new TypeError('Expected a preview class name')
    }

    return Object.freeze({
      kind: 'style',
      className,
      revealWhenActive
    } as const)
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

const registrationsKey = Symbol('preview registrations')
type Registration = readonly [string, (node: Node) => Preview]

export interface PreviewPlugin {
  readonly [registrationsKey]: readonly Registration[]
}

const defaults = new Map<string, Preview>([
  [definitions.Strong.kind, preview.mark({ className: 'strong' })],
  [definitions.Emphasis.kind, preview.mark({ className: 'emphasis' })],
  [definitions.Strikethrough.kind, preview.mark({ className: 'strike' })],
  [definitions.Mark.kind, preview.mark({ className: 'highlight' })],
  [
    definitions.Spoiler.kind,
    preview.mark({ className: 'spoiler', revealWhenActive: true })
  ],
  [definitions.Image.kind, preview.inline()],
  [
    definitions.Stamp.kind,
    preview.inline({
      revealOnArrow: 'from-boundary',
      deleteBackward: 'delete-grapheme'
    })
  ]
])

export function definePreviewPlugin(
  configure: (handlers: PreviewHandlers) => void
): PreviewPlugin {
  const registrations: Registration[] = []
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

      const { kind, structure } = definition
      const select = (node: Node) => {
        const result = handler(node as DefinedNode<D>)

        if (result.kind === 'rendered-inline' && structure.role !== 'inline') {
          throw new TypeError('Expected an inline node: ' + kind)
        }

        if (result.kind === 'rendered-block' && structure.role !== 'block') {
          throw new TypeError('Expected a block node: ' + kind)
        }

        return result
      }

      registrations.push(Object.freeze([kind, select] as const))
    }
  }

  try {
    configure(Object.freeze(handlers))
  } finally {
    open = false
  }

  return Object.freeze({ [registrationsKey]: Object.freeze(registrations) })
}

export function configurePreviews(plugins: readonly PreviewPlugin[] = []) {
  const overrides = new Map(plugins.flatMap(plugin => plugin[registrationsKey]))

  return (node: Node) => {
    const override = overrides.get(node.kind)
    return override ? override(node) : defaults.get(node.kind)
  }
}
