import { Document } from '../src/document.js'
import { defineNode } from '../src/nodes.js'
import type { Handler } from '../src/renderer/types.js'
import { DocumentSchema } from '../src/schema.js'

export function snapshotTypes(context: Document) {
  // @ts-expect-error snapshots expose readonly children
  context.children.push(context.children[0]!)
  // @ts-expect-error snapshots expose readonly spans
  context.children[0]!.span.start = 0

  const definition = defineNode(
    'example',
    (data): data is { values: string[] } =>
      !!data &&
      typeof data === 'object' &&
      'values' in data &&
      Array.isArray(data.values) &&
      data.values.every(value => typeof value === 'string')
  )

  // @ts-expect-error The validator cannot establish a string payload.
  defineNode<'text', string>('text', data => typeof data === 'number')

  const opaque = defineNode('opaque', () => true)

  const node = context.children[0]!

  if (opaque.is(node)) {
    // @ts-expect-error Boolean validators leave the payload unknown.
    node.data.toUpperCase()
  }

  if (definition.is(node)) {
    // @ts-expect-error narrowing preserves readonly payloads
    node.data.values.push('changed')
  }
}

export const payloadTypes: Handler<{
  kind: 'example'
  data: { values: string[] }
}> = node => {
  // @ts-expect-error handler payloads are deeply readonly
  node.data.values.push('changed')
  return ''
}

export function schemaTypes() {
  const text = defineNode(
    'text',
    (data): data is { value: string } =>
      !!data &&
      typeof data === 'object' &&
      'value' in data &&
      typeof data.value === 'string'
  )

  const document = new DocumentSchema([text]).createDocument({
    source: '',
    children: []
  })

  for (const node of document.walk()) {
    const value: string = node.data.value
    // @ts-expect-error a validated schema retains its exact node kind
    const other: 'other' = node.kind
    // @ts-expect-error typed traversal remains readonly
    node.data.value = value
    void other
  }

  // @ts-expect-error Specific node unions require their validating schema.
  new Document<{ kind: 'text'; data: string }>({
    source: '',
    children: []
  })

  new Document<{ kind: 'text'; data: string }>(
    { source: '', children: [] },
    // @ts-expect-error Limits cannot replace a specific node union's schema.
    {}
  )

  // @ts-expect-error Open schemas must widen their node union through withUnknownNodes.
  new DocumentSchema([text], { unknown: 'preserve' })

  const open = new DocumentSchema([text]).withUnknownNodes().createDocument({
    source: '',
    children: []
  })

  for (const node of open.walk()) {
    // @ts-expect-error Unknown nodes cannot claim the declared text payload.
    const value: string = node.data.value
    void value
  }
}
