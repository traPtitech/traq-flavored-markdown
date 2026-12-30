import type {
  DefinedNode,
  Document,
  NodeDefinition
} from '@traq-flavored-markdown/core'
import { assertSynchronous } from '@traq-flavored-markdown/core/validation'
import type {
  InlinePreviewEditing,
  SourcePreview
} from '@traq-flavored-markdown/editor-core'
import { type Node, schema } from '@traq-flavored-markdown/profile-traq/nodes'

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
    if (
      typeof className !== 'string' ||
      !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(className)
    ) {
      throw new TypeError('Expected a preview class name')
    }

    if (typeof revealWhenActive !== 'boolean') {
      throw new TypeError('Expected a boolean for revealWhenActive')
    }

    return Object.freeze({
      kind: 'style',
      className,
      revealWhenActive
    } as const)
  },
  inline(editing?: InlinePreviewEditing) {
    if (editing === undefined) return inline
    if (!editing || typeof editing !== 'object' || Array.isArray(editing)) {
      throw new TypeError('Expected inline preview editing options')
    }

    const { revealOnArrow, deleteBackward } = editing

    if (
      revealOnArrow !== undefined &&
      revealOnArrow !== 'on-arrival' &&
      revealOnArrow !== 'from-boundary'
    ) {
      throw new TypeError('Invalid revealOnArrow option')
    }

    if (
      deleteBackward !== undefined &&
      deleteBackward !== 'reveal-source' &&
      deleteBackward !== 'delete-grapheme'
    ) {
      throw new TypeError('Invalid deleteBackward option')
    }

    return Object.freeze({
      kind: 'rendered-inline' as const,
      editing: Object.freeze({
        ...(revealOnArrow && { revealOnArrow }),
        ...(deleteBackward && { deleteBackward })
      })
    })
  }
})

type PreviewRule<D extends NodeDefinition> =
  Preview | ((node: DefinedNode<D>) => Preview)

export interface PreviewHandlers {
  replace<D extends NodeDefinition>(definition: D, rule: PreviewRule<D>): void
}

const registrationsKey = Symbol('preview registrations')
interface Registration {
  readonly definition: NodeDefinition
  readonly select: (node: Node) => Preview
}

export interface PreviewPlugin {
  readonly [registrationsKey]: readonly Registration[]
}

function snapshotPreview(definition: NodeDefinition, value: Preview): Preview {
  assertSynchronous(value, 'Preview handlers must be synchronous')
  const { kind, structure } = definition

  switch (value?.kind) {
    case 'rendered-inline':
      if (structure.role !== 'inline') {
        throw new TypeError('Expected an inline node: ' + kind)
      }

      return preview.inline(value.editing)
    case 'rendered-block':
      if (structure.role !== 'block') {
        throw new TypeError('Expected a block node: ' + kind)
      }

      return preview.block()
    case 'style':
      return preview.mark(value)
    case 'source':
      return preview.source()
    default:
      throw new TypeError('Invalid preview for ' + kind)
  }
}

function selector<D extends NodeDefinition>(
  definition: D,
  rule: PreviewRule<D>
): Registration['select'] {
  if (typeof rule === 'function') {
    return node => snapshotPreview(definition, rule(node as DefinedNode<D>))
  }

  const value = snapshotPreview(definition, rule)
  return () => value
}

export function definePreviewPlugin(
  configure: (handlers: PreviewHandlers) => void
): PreviewPlugin {
  const registrations: Registration[] = []
  let open = true

  const handlers: PreviewHandlers = {
    replace<D extends NodeDefinition>(definition: D, rule: PreviewRule<D>) {
      if (!open) throw new TypeError('Preview configuration has finished')

      if (!schema.hasDefinition(definition)) {
        throw new TypeError('Unknown preview definition: ' + definition.kind)
      }

      const select = selector(definition, rule)
      registrations.push(Object.freeze({ definition, select }))
    }
  }

  try {
    assertSynchronous(
      configure(Object.freeze(handlers)),
      'Preview configuration must be synchronous'
    )
  } finally {
    open = false
  }

  return Object.freeze({ [registrationsKey]: Object.freeze(registrations) })
}

export function createPreviewOverride(plugins: readonly PreviewPlugin[] = []) {
  const overrides = new Map<string, Registration>()

  for (const plugin of plugins) {
    if (!plugin?.[registrationsKey]) {
      throw new TypeError('Expected a plugin from definePreviewPlugin')
    }

    for (const registration of plugin[registrationsKey]) {
      overrides.set(registration.definition.kind, registration)
    }
  }

  return (document: Document, node: Node) => {
    const registration = overrides.get(node.kind)
    if (!registration) return undefined

    if (!document.hasDefinition(registration.definition)) {
      throw new TypeError(
        'Preview requires a document schema for: ' + node.kind
      )
    }

    return registration.select(node)
  }
}
