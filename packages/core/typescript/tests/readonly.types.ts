import type { Document } from '../src/document.js'
import { defineNode } from '../src/nodes.js'
import type { Handler } from '../src/renderer/types.js'
import { createDocumentSchema } from '../src/schema.js'
import { createDocument } from '../src/spi.js'

export function snapshotTypes(context: Document) {
  // @ts-expect-error snapshots expose readonly children
  context.children.push(context.children[0]!)
  // @ts-expect-error snapshots expose readonly spans
  context.children[0]!.span.start = 0

  const definition = defineNode({
    kind: 'example',
    data: (data): data is { values: string[] } =>
      !!data &&
      typeof data === 'object' &&
      'values' in data &&
      Array.isArray(data.values) &&
      data.values.every(value => typeof value === 'string')
  })

  defineNode<'text', string>({
    kind: 'text',
    // @ts-expect-error The validator cannot establish a string payload.
    data: data => typeof data === 'number'
  })

  const opaque = defineNode({ kind: 'opaque', data: () => true })

  const input = {
    kind: 'text',
    data: 'hello',
    children: [],
    span: { start: 0, end: 5 }
  }
  // @ts-expect-error Only a snapshot node can identify a position.
  context.indexOf(input)
  context.indexOf(context.resolveNode(input))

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
  const text = defineNode({
    kind: 'text',
    data: (data): data is { value: string } =>
      !!data &&
      typeof data === 'object' &&
      'value' in data &&
      typeof data.value === 'string'
  })

  const document = createDocument({
    schema: createDocumentSchema({ definitions: [text] }),
    input: {
      source: '',
      children: []
    }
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
  createDocument<{ kind: 'text'; data: string }>({
    input: { source: '', children: [] }
  })

  // @ts-expect-error Schema views reuse ownership through withSchema.
  createDocument({ input: document, schema: createDocumentSchema() })

  // @ts-expect-error Open schemas must widen their node union through withUnknownNodes.
  createDocumentSchema({ definitions: [text], unknown: 'preserve' })

  const open = createDocument({
    schema: createDocumentSchema({ definitions: [text] }).withUnknownNodes(),
    input: {
      source: '',
      children: []
    }
  })

  for (const node of open.walk()) {
    // @ts-expect-error Unknown nodes cannot claim the declared text payload.
    const value: string = node.data.value
    void value
  }
}
