import { createRenderer } from '@traq-flavored-markdown/core/renderer'
import {
  Document,
  DocumentSchema,
  DocumentValidationError,
  FlatInput,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

test('document contracts remain active when no renderer handles their nodes', () => {
  const text = defineNode(
    'text',
    (data): data is { value: string } =>
      typeof data === 'object' &&
      data !== null &&
      'value' in data &&
      typeof data.value === 'string',
    { role: 'inline', children: { kind: 'leaf' } }
  )

  const schema = new DocumentSchema([text])
  const renderer = createRenderer(() => undefined)

  const input = {
    source: 'text',
    children: [
      { kind: 'text', data: { value: 42 }, span: { start: 0, end: 4 } }
    ]
  }

  expect(() => renderer.render(schema.createDocument(input))).toThrow(
    DocumentValidationError
  )
  expect(() => renderer.render(schema.createDocument(input))).toThrow(/payload/)
})

test('document boundary errors identify the failing source path and resource', () => {
  for (const [input, options, detail] of [
    [
      {
        source: 'é',
        children: [{ kind: 'x', data: {}, span: { start: 1, end: 2 } }]
      },
      {},
      { code: 'invalid_document', path: '$.children[0].span' }
    ],
    [
      {
        source: '',
        children: [
          {
            kind: 'x',
            data: { nested: { value: '\ud800' } },
            span: { start: 0, end: 0 }
          }
        ]
      },
      {},
      {
        code: 'invalid_document',
        path: '$.children[0].data["nested"]["value"]'
      }
    ],
    [
      { source: 'large', children: [] },
      { limits: { ...documentLimits, sourceBytes: 1 } },
      { code: 'resource_limit', path: '$.source', resource: 'source_bytes' }
    ]
  ] as const) {
    let failure: unknown

    try {
      new Document(input, options)
    } catch (error) {
      failure = error
    }

    expect(failure).toBeInstanceOf(DocumentValidationError)
    expect(failure).toMatchObject(detail)
  }
})

test('owned documents retain their identity under compatible runtime limits', () => {
  const schema = new DocumentSchema().withUnknownNodes()
  const limits = { sourceBytes: 1, nodes: 1, depth: 1, payloadBytes: 4 }
  const document = schema.createDocument(
    {
      source: 'x',
      children: [
        { kind: 'token', span: { start: 0, end: 1 }, data: { values: ['猫'] } }
      ]
    },
    { limits }
  )

  expect(schema.createDocument(document, { limits })).toBe(document)

  for (const [name, resource] of [
    ['sourceBytes', 'source_bytes'],
    ['nodes', 'nodes'],
    ['depth', 'depth'],
    ['payloadBytes', 'payload_bytes']
  ] as const) {
    let failure: unknown

    try {
      schema.createDocument(document, {
        limits: { ...limits, [name]: limits[name] - 1 }
      })
    } catch (error) {
      failure = error
    }

    expect(failure).toMatchObject({ code: 'resource_limit', resource })
  }
})

test('schemas reuse owned snapshots and detach external inputs', () => {
  let validations = 0

  const text = defineNode('text', (data): data is { value: string } => {
    validations++

    return (
      typeof data === 'object' &&
      data !== null &&
      'value' in data &&
      typeof data.value === 'string'
    )
  })

  const schema = new DocumentSchema([text])

  const input = {
    source: '',
    children: [
      { kind: 'text', data: { value: 'original' }, span: { start: 0, end: 0 } }
    ]
  }
  const document = schema.createDocument(input)

  expect(schema.createDocument(document)).toBe(document)
  expect(schema.withUnknownNodes().createDocument(document)).toBe(document)
  expect(validations).toBe(2)

  input.children[0]!.data.value = 'changed'
  expect(document.children[0]!.data.value).toBe('original')

  expect(schema.createDocument(input).children[0]!.data.value).toBe('changed')

  expect(validations).toBe(3)
})

test('unknown node policy and typed renderer requirements are explicit', () => {
  const text = defineNode('text', data => typeof data === 'string')

  const schema = new DocumentSchema([text])

  const unknown = {
    source: 'extension',
    children: [{ kind: 'extension', data: {}, span: { start: 0, end: 9 } }]
  }

  expect(() => schema.createDocument(unknown)).toThrow(/Unknown node/)

  expect(
    schema.withUnknownNodes().createDocument(unknown).children[0]!.kind
  ).toBe('extension')

  let calls = 0

  const renderer = createRenderer(handlers =>
    handlers.add(text, node => {
      calls++
      return node.data
    })
  )

  const input = {
    source: '',
    children: [{ kind: 'text', data: 'value', span: { start: 0, end: 0 } }]
  }

  expect(() => renderer.render(new Document(input))).toThrow(
    /requires a document schema/
  )

  const sameKindWithDifferentPayload = defineNode(
    'text',
    data => typeof data === 'number'
  )

  const unrelated = new DocumentSchema([
    sameKindWithDifferentPayload
  ]).createDocument({
    source: '',
    children: [{ kind: 'text', data: 42, span: { start: 0, end: 0 } }]
  })

  expect(() => renderer.render(unrelated)).toThrow(/requires a document schema/)
  expect(calls).toBe(0)
  expect(renderer.render(schema.createDocument(input))).toBe('value')
})

test('cached narrowing accepts only the owned snapshot, never the mutable source node', () => {
  const text = defineNode('text', data => typeof data === 'string')

  const input = {
    kind: 'text',
    children: [],
    data: 'before' as unknown,
    span: { start: 0, end: 0 }
  }

  const context = new DocumentSchema([text]).createDocument({
    source: '',
    children: [input]
  })

  input.data = 42
  expect(() => context.matches(input, text)).toThrow(/owned snapshot/)
  const snapshot = context.node(input)
  expect(context.matches(snapshot, text)).toBe(true)
  expect(snapshot.data).toBe('before')
})

test('preorder IDs resolve the same children, parents and sibling boundaries', () => {
  const node = { kind: 'opaque', span: { start: 0, end: 1 }, data: {} }
  const input = new FlatInput('ab', [
    { node, parent: -1, end: 2 },
    { node: { ...node }, parent: 0, end: 2 },
    { node: { ...node, span: { start: 1, end: 2 } }, parent: -1, end: 3 }
  ])
  const doc = new Document(input)
  const [a, b, c] = [doc.nodeAt(0), doc.nodeAt(1), doc.nodeAt(2)]
  expect(doc.nodeCount).toBe(3)
  expect(doc.indexOf(a)).toBe(0)
  expect([...doc.childrenOf()]).toEqual([a, c])
  expect([...doc.childrenOf(a)]).toEqual([b])
  expect(doc.parentOf(b)).toBe(a)
  expect(doc.subtreeEnd(a)).toBe(2)
  expect(doc.previousSiblingOf(c)).toBe(a)
  expect(doc.nextSiblingOf(a)).toBe(c)
  expect(doc.nextSiblingOf(b)).toBeUndefined()
  expect(() => doc.nodeAt(3)).toThrow()
  expect(() => doc.indexOf({ ...a })).toThrow()
  for (const row of [
    { node, parent: 1, end: 1 },
    { node, parent: -1, end: 0 },
    { node, parent: -1, end: 2 },
    { node: { ...node, children: [] }, parent: -1, end: 1 }
  ]) {
    expect(() => new Document(new FlatInput('a', [row]))).toThrow(
      DocumentValidationError
    )
  }
})

test('an open schema rechecks parent roles even after validation with more declarations', () => {
  const parent = defineNode('parent', () => true, {
    role: 'block',
    children: { kind: 'roles', nonempty: true, roles: ['inline'] }
  })
  const child = defineNode('child', () => true, {
    role: 'inline',
    children: { kind: 'leaf' }
  })
  const span = { start: 0, end: 1 }
  const raw = {
    source: 'x',
    children: [
      {
        kind: 'parent',
        data: {},
        span,
        children: [{ kind: 'child', data: {}, span }]
      }
    ]
  }
  const open = new DocumentSchema([parent]).withUnknownNodes()
  const complete = new DocumentSchema([parent, child])
  const document = complete.createDocument(raw)
  expect(complete.createDocument(document)).toBe(document)
  expect(() => open.createDocument(raw)).toThrow(/Invalid node children/)
  expect(() => open.createDocument(document)).toThrow(/Invalid node children/)
})
