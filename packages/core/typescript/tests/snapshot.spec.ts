import {
  type DocumentLimits,
  createDocumentSchema,
  documentLimits
} from '@traq-flavored-markdown/core'
import {
  FlatInput,
  type FlatRecord,
  type NodeInput,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

import limitFixture from '../../../../tests/fixtures/document-limits.json' with { type: 'json' }

const opaqueSchema = createDocumentSchema().withUnknownNodes()

const node = (start = 0, end = 0) => ({
  kind: 'part',
  span: { start, end },
  data: 'é'
})

function inputs(children: NodeInput[]) {
  const parent = node(0, 4)

  return [
    { source: '猫ab', children: [{ ...parent, children }] },
    new FlatInput('猫ab', [
      { node: parent, parent: -1, end: children.length + 1 },
      ...children.map((node, index) => ({ node, parent: 0, end: index + 2 }))
    ])
  ]
}

test('flat snapshots reuse validated text and still enforce each document limit', () => {
  const input = new FlatInput('猫😀', [])
  const text = FlatInput.sourceText(input)
  expect(createDocument({ input, schema: opaqueSchema }).source).toBe(text)

  expect(() =>
    createDocument({
      input,
      schema: opaqueSchema,
      limits: { ...documentLimits, sourceBytes: 6 }
    })
  ).toThrow(/source byte limit/)

  Object.defineProperty(input, 'source', { value: 'new' })
  expect(createDocument({ input, schema: opaqueSchema }).source.text).toBe(
    'new'
  )
  expect(text.text).toBe('猫😀')
})

test('document limits report the shared resource and failure location', () => {
  const { document, usage, failures } = limitFixture
  const { children, ...root } = document.children[0]!
  const flat = new FlatInput(document.source, [
    { node: root, parent: -1, end: 1 + children.length },
    ...children.map((node, index) => ({ node, parent: 0, end: index + 2 }))
  ])
  const keys: Record<string, keyof DocumentLimits> = {
    source_bytes: 'sourceBytes',
    payload_bytes: 'payloadBytes',
    nodes: 'nodes',
    depth: 'depth'
  }

  for (const input of [document, flat]) {
    const build = (limits: DocumentLimits) =>
      createDocument({ input, schema: opaqueSchema, limits })
    const snapshot = build(usage)

    for (const failure of failures) {
      const { resource, limit, actual } = failure
      const limits = { ...usage, [keys[resource]!]: limit }
      const location =
        input === flat ? failure.location : (failure.tree ?? failure.location)
      const expected = { code: 'resource_limit', resource, limit }
      expect(() => build(limits)).toThrow(
        expect.objectContaining({
          ...expected,
          actual: resource === 'payload_bytes' ? undefined : actual,
          nodePath: location?.nodePath,
          span: location?.span
        })
      )

      expect(() => snapshot.withSchema(opaqueSchema, limits)).toThrow(
        expect.objectContaining({
          ...expected,
          actual,
          nodePath: undefined,
          span: undefined
        })
      )
    }
  }
})

test('tree and flat readers share depth, node and cumulative payload budgets', () => {
  const limits = { depth: 2, nodes: 3, payloadBytes: 6, sourceBytes: 5 }

  for (const input of inputs([node(0, 3), node(3, 4)])) {
    const document = createDocument({ input, schema: opaqueSchema, limits })
    expect(document.nodeCount).toBe(3)
    expect(document.subtreeEnd(document.nodeAt(0))).toBe(3)
    expect(document.parentOf(document.nodeAt(2))).toBe(document.nodeAt(0))
    expect(Object.isFrozen(document.children)).toBe(true)
    expect(Object.isFrozen(document.children[0]!.children)).toBe(true)

    for (const [key, resource] of [
      ['depth', 'depth'],
      ['nodes', 'nodes'],
      ['payloadBytes', 'payload_bytes'],
      ['sourceBytes', 'source_bytes']
    ] as const) {
      expect(() =>
        createDocument({
          input,
          schema: opaqueSchema,
          limits: { ...limits, [key]: limits[key] - 1 }
        })
      ).toThrow(expect.objectContaining({ code: 'resource_limit', resource }))
    }
  }
})

test('tree and flat readers reject invalid spans and shared node identities', () => {
  const shared = node()

  for (const [children, reason] of [
    [[node(0, 1)], /span/],
    [[node(0, 5)], /span/],
    [[node(0, 3), node(0, 4)], /span/],
    [[shared, shared], /tree/]
  ] as const) {
    for (const input of inputs([...children])) {
      expect(() => createDocument({ input, schema: opaqueSchema })).toThrow(
        reason
      )
    }
  }
})

test('deep documents are bounded by the configured depth independently of the call stack', () => {
  const depth = 4096
  const limits = { ...documentLimits, depth }
  const records: FlatRecord[] = []
  let children: NodeInput[] = []

  for (let index = 0; index < depth; index++) {
    records.push({ node: node(), parent: index - 1, end: depth })
    children = [{ ...node(), children }]
  }

  for (const input of [{ source: '', children }, new FlatInput('', records)]) {
    const document = createDocument({ input, schema: opaqueSchema, limits })
    expect(document.nodeCount).toBe(depth)
    expect(document.subtreeEnd(document.nodeAt(0))).toBe(depth)
  }
})

test('oversized arrays fail the node budget before reading any entries', () => {
  const size = documentLimits.nodes + 1

  for (const input of [
    { source: '', children: new Array<NodeInput>(size) },
    {
      source: '',
      children: [{ ...node(), children: new Array<NodeInput>(size - 1) }]
    },
    new FlatInput('', new Array<FlatRecord>(size))
  ]) {
    expect(() => createDocument({ input, schema: opaqueSchema })).toThrow(
      /node limit/
    )
  }
})

test('flat rows stay inside the active subtree and keep the immediate parent', () => {
  for (const [parent, end] of [
    [-1, 2],
    [0, 3]
  ] as const) {
    const input = new FlatInput('', [
      { node: node(), parent: -1, end: 2 },
      { node: node(), parent, end },
      { node: node(), parent: -1, end: 3 }
    ])

    expect(() => createDocument({ input, schema: opaqueSchema })).toThrow(
      expect.objectContaining({ path: '$.children[0].children[0]' })
    )
  }
})

test('flat input fields and array entries never invoke accessors', () => {
  let reads = 0
  const descriptor = {
    get() {
      reads++
      return 0
    },
    enumerable: true
  }
  const row = { node: node(), parent: -1, end: 1 }

  for (const input of [
    Object.defineProperty(new FlatInput('', [row]), 'records', descriptor),
    new FlatInput('', Object.defineProperty([row], '0', descriptor)),
    new FlatInput('', [Object.defineProperty({ ...row }, 'end', descriptor)]),
    new FlatInput('', [
      Object.defineProperty({ ...row }, 'parent', descriptor)
    ]),
    new FlatInput('', [
      { ...row, node: Object.defineProperty(node(), 'data', descriptor) }
    ])
  ]) {
    expect(() => createDocument({ input, schema: opaqueSchema })).toThrow(
      /accessors/
    )
  }

  expect(reads).toBe(0)
})

test('codec tables share immutable spans and snapshot payloads independently', () => {
  const builder = FlatInput.builder('ab')
  const data = { items: [1] }
  builder.append(-1, 1, 'example', 0, 2, data)
  const input = builder.finish()
  const row = input.records[0]!
  const document = createDocument({ input, schema: opaqueSchema })

  for (const value of [input.records, row, row.node, row.node.span]) {
    expect(Object.isFrozen(value)).toBe(true)
  }

  expect(() => builder.append(-1, 2, 'extra', 2, 2, {})).toThrow()
  expect(document.nodeAt(0).span).toBe(row.node.span)

  data.items[0] = 2
  expect(document.nodeAt(0).data).toEqual({ items: [1] })
})

test('codec tables enforce topology, span, payload and resource checks', () => {
  const create = (
    parent: number,
    end: number,
    endByte: number,
    data: unknown,
    limits: DocumentLimits = documentLimits
  ) => {
    const builder = FlatInput.builder('ab')
    builder.append(parent, end, 'example', 0, endByte, data)
    return createDocument({
      input: builder.finish(),
      schema: opaqueSchema,
      limits
    })
  }

  expect(() => create(0, 1, 1, {})).toThrow(/subtree/)
  expect(() => create(-1, 2, 1, {})).toThrow(/subtree/)
  expect(() => create(-1, 1, 3, {})).toThrow(/span/)
  expect(() => create(-1, 1, 2, { value: NaN })).toThrow(/finite/)
  expect(() =>
    create(-1, 1, 2, 'large', { ...documentLimits, payloadBytes: 1 })
  ).toThrow(/payload/)

  let reads = 0
  const data = {
    get value() {
      return ++reads
    }
  }

  expect(() => create(-1, 1, 2, data)).toThrow(/accessor/)
  expect(reads).toBe(0)
})

test('payload failures retain the nested node and its source span', () => {
  const span = { start: 1, end: 3 }

  function build(data: unknown) {
    return createDocument({
      schema: opaqueSchema,
      limits: { ...documentLimits, payloadBytes: 2 },
      input: {
        source: 'abc',
        children: [
          {
            kind: 'group',
            span: { start: 0, end: 3 },
            data: null,
            children: [
              { kind: 'text', span: { start: 0, end: 1 }, data: 'a' },
              { kind: 'text', span, data }
            ]
          }
        ]
      }
    })
  }

  const location = {
    path: '$.children[0].children[1].data["label"]',
    span,
    nodePath: [0, 1],
    cause: expect.any(TypeError)
  }

  expect(() => build({ label: 'bc' })).toThrow(
    expect.objectContaining({
      ...location,
      code: 'resource_limit',
      resource: 'payload_bytes',
      limit: 2
    })
  )
  expect(() => build({ label: NaN })).toThrow(
    expect.objectContaining({
      ...location,
      code: 'invalid_document'
    })
  )
})
