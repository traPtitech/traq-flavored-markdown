import {
  type DocumentSchema,
  DocumentValidationError,
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import { createRenderer } from '@traq-flavored-markdown/core/renderer'
import { FlatInput, createDocument } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

const opaqueSchema = createDocumentSchema().withUnknownNodes()

test('document contracts remain active when no renderer handles their nodes', () => {
  const text = defineNode({
    kind: 'text',
    data: (data): data is { value: string } =>
      typeof data === 'object' &&
      data !== null &&
      'value' in data &&
      typeof data.value === 'string',
    structure: { role: 'inline', children: { kind: 'leaf' } }
  })

  const schema = createDocumentSchema({ definitions: [text] })
  const renderer = createRenderer(() => undefined)

  const input = {
    source: 'text',
    children: [
      { kind: 'text', data: { value: 42 }, span: { start: 0, end: 4 } }
    ]
  }

  expect(() => renderer.render(createDocument({ schema, input }))).toThrow(
    DocumentValidationError
  )
  expect(() => renderer.render(createDocument({ schema, input }))).toThrow(
    /payload/
  )
})

test('document boundary errors identify the failing source path and resource', () => {
  for (const [input, options, detail] of [
    [
      {
        source: 'é',
        children: [{ kind: 'x', data: {}, span: { start: 1, end: 2 } }]
      },
      {},
      { code: 'invalid_document', path: '$.children[0].span', nodePath: [0] }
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
        path: '$.children[0].data["nested"]["value"]',
        nodePath: [0]
      }
    ],
    [
      { source: 'large', children: [] },
      { limits: { ...documentLimits, sourceBytes: 1 } },
      {
        code: 'resource_limit',
        path: '$.source',
        resource: 'source_bytes',
        limit: 1
      }
    ],
    [
      { source: '猫', children: [] },
      { limits: { ...documentLimits, sourceBytes: 1 } },
      {
        code: 'resource_limit',
        path: '$.source',
        resource: 'source_bytes',
        limit: 1,
        actual: 3
      }
    ]
  ] as const) {
    let failure: unknown

    try {
      createDocument({ input, schema: opaqueSchema, ...options })
    } catch (error) {
      failure = error
    }

    expect(failure).toBeInstanceOf(DocumentValidationError)
    expect(failure).toMatchObject(detail)
  }
})

test('node paths stop at the payload even when a property looks like a tree index', () => {
  const failure = new DocumentValidationError('Invalid payload', {
    path: '$.children[1].children[12].data[".children[7]"]'
  })

  expect(failure.nodePath).toEqual([1, 12])
  expect(Object.isFrozen(failure.nodePath)).toBe(true)
  expect(new DocumentValidationError('Source').nodePath).toBeUndefined()
})

test('the SPI requires a schema even for empty documents and existing views', () => {
  const input = { source: '', children: [] }
  const document = createDocument({ input, schema: opaqueSchema })

  for (const candidate of [undefined, null, false, {}]) {
    const schema = candidate as DocumentSchema

    expect(() => createDocument({ input, schema })).toThrow(TypeError)
    expect(() => document.withSchema(schema)).toThrow(TypeError)
  }
})

test('owned documents retain their identity under compatible runtime limits', () => {
  const schema = createDocumentSchema().withUnknownNodes()
  const limits = { sourceBytes: 1, nodes: 1, depth: 1, payloadBytes: 4 }
  const document = createDocument({
    schema,
    input: {
      source: 'x',
      children: [
        { kind: 'token', span: { start: 0, end: 1 }, data: { values: ['猫'] } }
      ]
    },
    limits
  })

  expect(document.withSchema(schema, limits)).toBe(document)

  for (const [name, resource] of [
    ['sourceBytes', 'source_bytes'],
    ['nodes', 'nodes'],
    ['depth', 'depth'],
    ['payloadBytes', 'payload_bytes']
  ] as const) {
    let failure: unknown

    try {
      document.withSchema(schema, { ...limits, [name]: limits[name] - 1 })
    } catch (error) {
      failure = error
    }

    expect(failure).toMatchObject({
      code: 'resource_limit',
      resource,
      limit: limits[name] - 1,
      actual: limits[name]
    })
  }
})

test('schemas reuse owned snapshots and detach external inputs', () => {
  let validations = 0

  const text = defineNode({
    kind: 'text',
    data: (data): data is { value: string } => {
      validations++

      return (
        typeof data === 'object' &&
        data !== null &&
        'value' in data &&
        typeof data.value === 'string'
      )
    }
  })

  const schema = createDocumentSchema({ definitions: [text] })

  const input = {
    source: '',
    children: [
      { kind: 'text', data: { value: 'original' }, span: { start: 0, end: 0 } }
    ]
  }
  const document = createDocument({ schema, input })

  expect(document.withSchema(schema)).toBe(document)
  const open = document.withSchema(schema.withUnknownNodes())
  expect(open).not.toBe(document)
  expect(open.children).toBe(document.children)
  expect(open.source).toBe(document.source)
  expect(validations).toBe(1)

  input.children[0]!.data.value = 'changed'
  expect(document.children[0]!.data.value).toBe('original')

  expect(createDocument({ schema, input }).children[0]!.data.value).toBe(
    'changed'
  )

  expect(validations).toBe(2)
})

test('schema changes validate new and replaced payload definitions by identity', () => {
  const calls: string[] = []
  const text = defineNode({
    kind: 'text',
    data: value => {
      calls.push('text')
      return typeof value === 'string'
    }
  })

  const badge = defineNode({
    kind: 'badge',
    data: value => {
      calls.push('badge')
      return typeof value === 'number'
    }
  })

  const strict = defineNode({
    kind: 'text',
    data: value => {
      calls.push('strict')
      return value === 'allowed'
    }
  })

  const schema = createDocumentSchema({
    definitions: [text]
  }).withUnknownNodes()
  const span = { start: 0, end: 0 }
  const original = createDocument({
    schema,
    input: {
      source: '',
      children: [
        { kind: 'text', span, data: 'other' },
        { kind: 'badge', span, data: 1 }
      ]
    }
  })

  const extended = original.withSchema(schema.extend({ definitions: [badge] }))
  expect(calls).toEqual(['text', 'badge'])

  const replacement = createDocumentSchema({ definitions: [strict, badge] })
  expect(() => extended.withSchema(replacement)).toThrow(
    expect.objectContaining({ path: '$.children[0].data' })
  )
  expect(calls).toEqual(['text', 'badge', 'strict'])
})

test('validating another schema preserves ownership and isolates narrowing', () => {
  const first = defineNode({
    kind: 'text',
    data: (value): value is string => typeof value === 'string'
  })
  const other = defineNode({
    kind: 'text',
    data: (value): value is 'x' => value === 'x'
  })
  const input = { kind: 'text', data: 'x', span: { start: 0, end: 1 } }
  const original = createDocument({
    schema: createDocumentSchema({
      definitions: [first]
    }),
    input: {
      source: 'x',
      children: [input]
    }
  })
  const schema = createDocumentSchema({ definitions: [other] })
  const selected = original.withSchema(schema)

  expect(original.nodeAt(0)).toBe(selected.nodeAt(0))
  expect(selected.indexOf(original.nodeAt(0))).toBe(0)
  expect(selected.nodeAt(0).data).toBe('x')
  expect(selected.matches(selected.nodeAt(0), other)).toBe(true)
  expect(selected.hasDefinition(first)).toBe(false)
  expect(original.hasDefinition(other)).toBe(false)
  expect(() => original.matches(original.nodeAt(0), other)).toThrow(
    /not been validated/
  )
  expect(selected.withSchema(schema)).toBe(selected)
})

test('unknown node policy and typed renderer requirements are explicit', () => {
  const text = defineNode({
    kind: 'text',
    data: data => typeof data === 'string'
  })

  const schema = createDocumentSchema({ definitions: [text] })

  const unknown = {
    source: 'extension',
    children: [{ kind: 'extension', data: {}, span: { start: 0, end: 9 } }]
  }

  expect(() => createDocument({ schema, input: unknown })).toThrow(
    /Unknown node/
  )

  expect(
    createDocument({ schema: schema.withUnknownNodes(), input: unknown })
      .children[0]!.kind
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

  expect(() =>
    renderer.render(createDocument({ input, schema: opaqueSchema }))
  ).toThrow(/requires a document schema/)

  const sameKindWithDifferentPayload = defineNode({
    kind: 'text',
    data: data => typeof data === 'number'
  })

  const unrelated = createDocument({
    schema: createDocumentSchema({
      definitions: [sameKindWithDifferentPayload]
    }),
    input: {
      source: '',
      children: [{ kind: 'text', data: 42, span: { start: 0, end: 0 } }]
    }
  })

  expect(() => renderer.render(unrelated)).toThrow(/requires a document schema/)
  expect(calls).toBe(0)
  expect(renderer.render(createDocument({ schema, input }))).toBe('value')
})

test('cached narrowing accepts only the owned snapshot, never the mutable source node', () => {
  const text = defineNode({
    kind: 'text',
    data: data => typeof data === 'string'
  })

  const input = {
    kind: 'text',
    children: [],
    data: 'before' as unknown,
    span: { start: 0, end: 0 }
  }

  const context = createDocument({
    schema: createDocumentSchema({ definitions: [text] }),
    input: {
      source: '',
      children: [input]
    }
  })

  input.data = 42
  expect(() => context.matches(input as never, text)).toThrow(/owned snapshot/)
  const snapshot = context.resolveNode(input)
  expect(context.matches(snapshot, text)).toBe(true)
  expect(snapshot.data).toBe('before')
})

test('narrowing requires snapshot ownership and a validated contract', () => {
  const text = defineNode({
    kind: 'text',
    data: (value): value is string => typeof value === 'string'
  })

  const input = {
    kind: 'text',
    data: 42,
    span: { start: 0, end: 0 },
    children: []
  }

  const document = createDocument({
    input: { source: '', children: [input] },
    schema: opaqueSchema
  })

  expect(() => document.matches(input as never, text)).toThrow(/owned snapshot/)
  expect(() => document.matches(document.nodeAt(0), text)).toThrow(
    /not been validated/
  )
})

test('preorder IDs resolve the same children, parents and sibling boundaries', () => {
  const node = { kind: 'opaque', span: { start: 0, end: 1 }, data: {} }
  const input = new FlatInput('ab', [
    { node, parent: -1, end: 2 },
    { node: { ...node }, parent: 0, end: 2 },
    { node: { ...node, span: { start: 1, end: 2 } }, parent: -1, end: 3 }
  ])
  const doc = createDocument({ input, schema: opaqueSchema })
  const a = doc.resolveNode(node)
  const b = doc.nodeAt(1)
  const c = doc.nodeAt(2)

  expect(a).toBe(doc.nodeAt(0))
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
    expect(() =>
      createDocument({ input: new FlatInput('a', [row]), schema: opaqueSchema })
    ).toThrow(DocumentValidationError)
  }
})

test('an open schema rechecks parent roles even after validation with more declarations', () => {
  const parent = defineNode({
    kind: 'parent',
    data: () => true,
    structure: {
      role: 'block',
      children: { kind: 'roles', nonempty: true, roles: ['inline'] }
    }
  })
  const child = defineNode({
    kind: 'child',
    data: () => true,
    structure: {
      role: 'inline',
      children: { kind: 'leaf' }
    }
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
  const open = createDocumentSchema({
    definitions: [parent]
  }).withUnknownNodes()
  const complete = createDocumentSchema({ definitions: [parent, child] })
  const document = createDocument({ schema: complete, input: raw })
  expect(document.withSchema(complete)).toBe(document)
  expect(() => createDocument({ schema: open, input: raw })).toThrow(
    /Invalid node children/
  )
  expect(() => document.withSchema(open)).toThrow(/Invalid node children/)
})
