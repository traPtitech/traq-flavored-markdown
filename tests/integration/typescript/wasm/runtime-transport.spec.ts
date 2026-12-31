import {
  documentLimits as coreDocumentLimits,
  createDocumentSchema,
  defineNode
} from '@traq-flavored-markdown/core'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import { schema } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { Grammar, combine } from '@traq-flavored-markdown/sdk'
import {
  createAst,
  createRuntime as createRuntimeWithSchema,
  nativeOutput
} from '@traq-flavored-markdown/sdk/spi'
import { extractMessage, plainText } from '@traq-flavored-markdown/traq'
import { processingExtension } from '@traq-flavored-markdown/traq/spi'
import { expect, test } from 'bun:test'

import limitCases from '../../../fixtures/wasm-limits.json' with { type: 'json' }
import { wasmBytes, wasmMetadata } from './artifact.ts'
import { thrown } from './markdown-error.ts'

const { protocolId, limits } = wasmMetadata
const { document: documentLimits } = limits
const { instance } = await WebAssembly.instantiate(wasmBytes)
const parserFunctions = Object.entries(instance.exports).flatMap(
  ([name, value]) =>
    typeof value === 'function' &&
    !Object.hasOwn(processingExtension.exports, name)
      ? [[name, value.length] as const]
      : []
)
const processingFunctions = Object.entries(processingExtension.exports).map(
  ([name, signature]) => [name, signature.params.length] as const
)

const recipe = Grammar.of('test')
const createRuntime = (bytes: Uint8Array) =>
  createRuntimeWithSchema(bytes, schema, { extensions: [processingExtension] })

// A tiny module reproduces the packaged ABI with deterministic replies and traps.
function moduleBytes(
  reply: string | Uint8Array,
  protocol = protocolId,
  processing = true,
  extensions: Record<string, string> = processing
    ? { [processingExtension.name]: processingExtension.id }
    : {},
  artifactLimits = limits,
  sourceText?: unknown
): Uint8Array {
  const encoder = new TextEncoder()

  const leb = (value: number, signed = false): number[] => {
    const output: number[] = []

    for (;;) {
      const byte = value & 127
      value >>= 7

      const done = signed
        ? (value === 0 && !(byte & 64)) || (value === -1 && !!(byte & 64))
        : value === 0

      output.push(byte | (done ? 0 : 128))
      if (done) return output
    }
  }

  const raw = (v: string | Uint8Array) =>
    typeof v === 'string' ? encoder.encode(v) : v
  const text = (value: string | Uint8Array) => {
    const bytes = [...raw(value)]
    return [...leb(bytes.length), ...bytes]
  }

  const binary = [0, 97, 115, 109, 1, 0, 0, 0]

  const section = (id: number, bytes: number[]) =>
    binary.push(id, ...leb(bytes.length), ...bytes)

  const functions = processing
    ? [...parserFunctions, ...processingFunctions]
    : parserFunctions
  const arities = [...new Set(functions.map(([, arity]) => arity))]

  // Every operation uses i32 arguments and returns one i32.
  section(1, [
    ...leb(arities.length),
    ...arities.flatMap(arity => [
      0x60,
      ...leb(arity),
      ...Array<number>(arity).fill(0x7f),
      1,
      0x7f
    ])
  ])
  section(3, [
    ...leb(functions.length),
    ...functions.flatMap(([, arity]) => leb(arities.indexOf(arity)))
  ])

  section(5, [1, 0, 1])
  section(6, [1, 0x7f, 1, 0x41, 0, 0x0b])

  section(7, [
    functions.length + 1,
    ...functions.flatMap(([name], index) => [...text(name), 0, index]),
    ...text('memory'),
    2,
    0
  ])

  const contract = JSON.stringify({
    layout: [
      ['example.token', { object: [['value', 'uint']] }],
      ['commonmark.text', { object: [['value', 'string']] }],
      [
        'example.labels',
        {
          object: [
            ['type', { literal: 'labels' }],
            ['alignments', { array: { variants: ['center', 'left'] } }],
            ['value', 'string']
          ]
        }
      ]
    ],
    sourceText,
    contractId: 'fixture-runtime',
    protocolId: protocol,
    extensions,
    catalog: {
      orders: ['test'],
      groups: [],
      plugins: [],
      rules: [],
      pluginExports: []
    },
    limits: artifactLimits
  })

  const configured = JSON.stringify({ ok: { contractId: 'fixture-runtime' } })
  const constant = (value: number) => [0x41, ...leb(value, true)]

  const result = (pointer: number, content: string | Uint8Array) => [
    ...constant(pointer),
    0x24,
    0,
    ...constant(raw(content).length)
  ]

  const bodies = functions.map(([name]) => {
    let code: number[]

    if (name === 'input_ptr') {
      code = constant(1024)
    } else if (name === 'output_ptr') {
      code = [0x23, 0]
    } else if (name === 'contract_ptr') {
      code = constant(4096)
    } else if (name === 'contract_len') {
      code = constant(encoder.encode(contract).length)
    } else if (
      name.startsWith('configure') ||
      name === 'prepare_parser' ||
      name === 'drop_parser'
    ) {
      code = result(8192, configured)
    } else {
      code = reply === 'trap' ? [0x00] : result(16384, reply)
    }

    const body = [0, ...code, 0x0b]
    return [...leb(body.length), ...body]
  })

  section(10, [bodies.length, ...bodies.flat()])

  const data = (pointer: number, value: string | Uint8Array) => [
    0,
    ...constant(pointer),
    0x0b,
    ...text(value)
  ]

  section(11, [
    3,
    ...data(4096, contract),
    ...data(8192, configured),
    ...data(16384, reply)
  ])

  return new Uint8Array(binary)
}

type Token = { kind: 'example.token'; data: { value: number } }
const customSchema = createDocumentSchema<Token>({
  definitions: [
    defineNode({
      kind: 'example.token',
      data: (value): value is Token['data'] =>
        typeof value === 'object' &&
        value !== null &&
        'value' in value &&
        typeof value.value === 'number'
    })
  ]
})

function frame(token = false) {
  const bytes = new Uint8Array(16 + (token ? 21 : 0) + 1)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x424d4654, true)
  view.setUint32(4, Number(token), true)
  view.setUint32(8, Number(token), true)
  view.setUint32(12, 1, true)

  if (token) {
    view.setUint16(18, 65535, true)
    view.setUint16(20, 1, true)
    view.setUint32(28, 1, true)
    bytes[36] = 12
  }

  bytes[bytes.length - 1] = 120
  return bytes
}

function composite(doc: Uint8Array, syntax: number[], results?: unknown) {
  const extra =
    results === undefined
      ? new Uint8Array()
      : new TextEncoder().encode(JSON.stringify(results))
  const bytes = new Uint8Array(16 + doc.length + syntax.length + extra.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x524d4654, true)
  view.setUint32(4, doc.length, true)
  view.setUint32(8, syntax.length, true)
  view.setUint32(12, extra.length, true)
  bytes.set(doc, 16)
  bytes.set(syntax, 16 + doc.length)
  bytes.set(extra, bytes.length - extra.length)
  return bytes
}

test('a runtime disposed while reading grammar configuration cannot open a session', async () => {
  using runtime = await createRuntime(moduleBytes(frame()))
  const grammar = new Proxy(recipe, {
    get(target, key) {
      if (key !== 'configuration') return Reflect.get(target, key)

      return () => {
        runtime.dispose()
        return target.configuration()
      }
    }
  })

  expect(thrown(() => runtime.compile(grammar))).toMatchObject({
    code: 'disposed',
    operation: 'compile'
  })
})

test('extension configuration cannot outlive a runtime disposed while snapshotting options', async () => {
  using runtime = await createRuntime(moduleBytes(frame()))
  const configure = {
    name: 'configureProcessor',
    export: 'configure_processor',
    input: 'json',
    params: []
  } as const
  const options = new Proxy(
    {},
    {
      ownKeys() {
        runtime.dispose()
        return []
      }
    }
  )

  expect(
    thrown(() => runtime.openExtension(processingExtension, configure, options))
  ).toMatchObject({ code: 'disposed', operation: 'configureProcessor' })
})

test('transport faults close one instance and preserve structured operation context', async () => {
  for (const reply of [
    'trap',
    '{',
    '{}',
    '{"ok":{},"error":{}}',
    '{"ok":{}}',
    '{"error":{"code":"resource_limit","message":"bad"}}',
    '{"error":{"code":"resource_limit","message":"bad","resource":"nodes"}}',
    '{"error":{"code":"resource_limit","message":"bad","resource":"","limit":0}}',
    '{"error":{"code":"resource_limit","message":"bad","resource":"nodes","limit":-1}}',
    '{"error":{"code":"invalid_document","message":"bad","nodePath":[1,-2]}}',
    '{"error":{"code":"made_up","message":"bad"}}'
  ]) {
    const runtime = await createRuntime(moduleBytes(reply))
    const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))

    expect(thrown(() => parser.parse('x'))).toMatchObject({
      code: 'transport_error',
      operation: 'parse'
    })

    expect(thrown(() => parser.parse('again')).code).toBe(
      reply === 'trap' ? 'transport_error' : 'disposed'
    )
    runtime.dispose()
  }
})

test('malformed syntax records reject the complete reply and close the instance', async () => {
  for (const syntax of [[0], [1, 1, 0, 2, 0, 0], [0, 0, 0]]) {
    const reply = composite(frame(true), syntax)
    const runtime = await createRuntimeWithSchema(
      moduleBytes(reply),
      customSchema
    )

    const parser = runtime
      .compile(recipe)
      .withOutput(createAst(runtime.schema).withSyntax())

    expect(thrown(() => parser.parse('x'))).toMatchObject({
      code: 'transport_error',
      operation: 'parse',
      cause: { operation: 'parseWithSyntax' }
    })

    expect(thrown(() => parser.parse('again')).code).toBe('disposed')
    runtime.dispose()
  }
})

test('valid domain errors and host request errors leave the parser reusable', async () => {
  const detail = {
    code: 'invalid_document',
    message: 'Invalid node',
    path: '$.children[0]',
    span: { start: 1, end: 2 },
    phase: 'inline',
    rule: 'custom',
    payloadType: 'example.Text'
  }

  const runtime = await createRuntime(
    moduleBytes(JSON.stringify({ error: detail }))
  )

  const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))
  expect(thrown(() => parser.parse('\ud800')).code).toBe('invalid_utf8')
  // @ts-expect-error Exercise a JavaScript caller with an invalid input type.
  expect(thrown(() => parser.parse(1)).code).toBe('invalid_request')

  for (let attempt = 0; attempt < 2; attempt++) {
    const error = thrown(() => parser.parse('x'))

    expect(error).toMatchObject({
      code: detail.code,
      path: detail.path,
      span: detail.span,
      phase: detail.phase,
      rule: detail.rule,
      payloadType: detail.payloadType
    })

    expect(error.withOperation('another')).toMatchObject({
      phase: detail.phase,
      rule: detail.rule,
      payloadType: detail.payloadType,
      operation: 'another'
    })

    expect(error.cause).toEqual(detail)
  }

  runtime.dispose()
  expect(thrown(() => parser.parse('x')).code).toBe('disposed')
})

test('wire diagnostics preserve zero limits, node indices and public operations', async () => {
  const diagnostics = {
    code: 'resource_limit',
    resource: 'nodes',
    limit: 0,
    actual: 1,
    nodePath: [0, 2]
  }
  const detail = { ...diagnostics, message: 'Too many nodes' }
  const runtime = await createRuntime(
    moduleBytes(JSON.stringify({ error: detail }))
  )
  const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))

  for (const operation of ['parse', 'parseInline'] as const) {
    const failure = thrown(() => parser[operation]('x'))
    expect(failure).toMatchObject({ ...diagnostics, operation })
    expect(failure.cause).toMatchObject(
      operation === 'parse' ? detail : { operation: 'parse', cause: detail }
    )
    expect(Object.isFrozen(failure.nodePath)).toBe(true)
  }

  runtime.dispose()
})

test('internal errors with resource diagnostics preserve the Wasm instance', async () => {
  const detail = {
    code: 'internal_error',
    message: 'nodes limit exceeded',
    resource: 'nodes',
    path: '$.children[0]'
  }

  const runtime = await createRuntime(
    moduleBytes(JSON.stringify({ error: detail }))
  )
  const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))

  for (let attempt = 0; attempt < 2; attempt++) {
    const error = thrown(() => parser.parse('x'))
    expect(error).toMatchObject({
      code: detail.code,
      resource: detail.resource,
      path: detail.path,
      operation: 'parse',
      cause: detail
    })
  }

  runtime.dispose()
})

test('successful values and contract mismatches are checked before reaching callers', async () => {
  const runtime = await createRuntime(moduleBytes(frame()))

  expect(
    runtime.compile(recipe).withOutput(createAst(runtime.schema)).parse('x')
      .source.text
  ).toBe('x')

  runtime.dispose()
  await expect(createRuntime(moduleBytes('{}', 'stale'))).rejects.toMatchObject(
    {
      code: 'contract_mismatch'
    }
  )
})

test.each(limitCases)('Wasm limits: $name', async ({ limits, valid }) => {
  const bytes = moduleBytes(frame(), protocolId, false, {}, limits)

  if (!valid) {
    await expect(createRuntime(bytes)).rejects.toMatchObject({
      code: 'contract_mismatch'
    })

    return
  }

  using runtime = await createRuntime(bytes)
  const { document, ...transport } = limits
  expect(runtime.capabilities.limits).toMatchObject({
    ...document,
    ...transport
  })
})

test('an artifact can declare its own memory and source limits under the same protocol', async () => {
  const runtime = await createRuntime(
    moduleBytes(
      frame(),
      protocolId,
      false,
      {},
      {
        ...limits,
        memoryBytes: 65_536,
        document: { ...documentLimits, sourceBytes: 1 }
      }
    )
  )

  try {
    const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))
    expect(parser.parse('x').source.text).toBe('x')
    expect(thrown(() => parser.parse('xx'))).toMatchObject({
      code: 'resource_limit',
      resource: 'source_bytes'
    })
  } finally {
    runtime.dispose()
  }
})

test('invalid source-backed fields are rejected when the module is opened', async () => {
  for (const sourceText of [
    { kind: 'unknown', field: 'value' },
    { kind: 'example.token', field: 'typo' },
    { kind: 'example.token', field: 'value' }
  ]) {
    const bytes = moduleBytes(
      frame(),
      protocolId,
      false,
      {},
      limits,
      sourceText
    )

    await expect(
      createRuntimeWithSchema(bytes, customSchema)
    ).rejects.toMatchObject({
      code: 'contract_mismatch'
    })
  }
})

test('reply limits count decoded UTF-8 bytes separately from field framing', async () => {
  const reply = new Uint8Array(41)
  reply.set(frame(true).subarray(0, 36))
  const view = new DataView(reply.buffer)
  view.setUint32(8, 4, true)
  view.setUint16(16, 1, true)
  reply.set([3, ...new TextEncoder().encode('猫x')], 36)

  const open = (payloadBytes: number) =>
    createRuntime(
      moduleBytes(
        reply,
        protocolId,
        false,
        {},
        {
          ...limits,
          document: { ...documentLimits, payloadBytes }
        }
      )
    )

  using exact = await open(3)
  expect(
    exact.compile(recipe).withOutput(createAst(exact.schema)).parse('x')
      .children[0]?.data
  ).toEqual({
    value: '猫'
  })

  using over = await open(2)
  const parser = over.compile(recipe).withOutput(createAst(over.schema))
  expect(thrown(() => parser.parse('x')).code).toBe('transport_error')
  expect(thrown(() => parser.parse('x')).code).toBe('disposed')
})

test('TFMB charges array slots and UTF-8 contents independently of fixed tags and enum names', async () => {
  const labels = customSchema.withUnknownNodes()
  const payload = [1, 0, 3, ...new TextEncoder().encode('猫')]
  const reply = new Uint8Array(36 + payload.length + 1)
  reply.set(frame(true).subarray(0, 36))
  const view = new DataView(reply.buffer)
  view.setUint32(8, payload.length, true)
  view.setUint16(16, 2, true)
  reply.set([...payload, 120], 36)

  const open = (reply: string | Uint8Array, payloadBytes: number) =>
    createRuntimeWithSchema(
      moduleBytes(reply, protocolId, true, undefined, {
        ...limits,
        document: { ...documentLimits, payloadBytes }
      }),
      labels,
      { extensions: [processingExtension] }
    )

  using reader = await open(reply, 4)
  const document = reader
    .compile(recipe)
    .withOutput(createAst(reader.schema))
    .parse('x')
  expect(document.children[0]?.data).toEqual({
    type: 'labels',
    alignments: ['center'],
    value: '猫'
  })

  using tooSmall = await open(reply, 3)
  const parser = tooSmall.compile(recipe).withOutput(createAst(tooSmall.schema))
  expect(thrown(() => parser.parse('x')).code).toBe('transport_error')

  using writer = await open(composite(new Uint8Array(), [], ['text']), 4)
  using renderer = writer.prepare(plainText())
  const oversized = createDocument({
    schema: labels,
    input: {
      source: 'x',
      children: [
        {
          kind: 'example.labels',
          span: { start: 0, end: 1 },
          data: { type: 'labels', alignments: ['center', 'left'], value: '猫' }
        }
      ]
    }
  })

  expect(thrown(() => renderer.process(oversized))).toMatchObject({
    code: 'resource_limit',
    resource: 'payload_bytes',
    limit: 4,
    path: '$.children[0].data',
    nodePath: [0],
    span: { start: 0, end: 1 },
    operation: 'process'
  })
  expect(renderer.process(document)).toBe('text')
})

test('outgoing documents follow the advertised limits without closing the runtime', async () => {
  const document = { sourceBytes: 3, nodes: 1, payloadBytes: 3, depth: 1 }
  const bytes = moduleBytes(
    composite(new Uint8Array(), [], ['text']),
    protocolId,
    true,
    undefined,
    {
      ...limits,
      document
    }
  )
  using runtime = await createRuntime(bytes)
  using renderer = runtime.prepare(plainText())

  expect(runtime.capabilities.limits).toMatchObject(document)

  const text = (value: string) => ({
    kind: 'commonmark.text',
    span: { start: 0, end: 3 },
    data: { value }
  })

  const render = (value: string) =>
    renderer.process(
      createDocument({
        schema,
        input: { source: '猫', children: [text(value)] }
      })
    )

  expect(thrown(() => render('猫!'))).toMatchObject({
    code: 'resource_limit',
    resource: 'payload_bytes'
  })
  expect(render('猫')).toBe('text')
})

test('a parser-only runtime can use the application’s node contracts', async () => {
  const bytes = moduleBytes(frame(true), protocolId, false)
  const runtime = await createRuntimeWithSchema(bytes, customSchema, {
    extensions: [processingExtension]
  })

  try {
    expect(runtime.capabilities.extensions).not.toContain(
      processingExtension.name
    )
    expect(runtime.capabilities.catalog.plugins).toEqual([])

    const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))
    const document = parser.parse('x')
    using processor = runtime.prepare(createAst(customSchema))
    expect(processor.process(document)).toBe(document)
    const value: number | undefined = document.children[0]?.data.value
    expect(value).toBe(12)
    expect(thrown(() => runtime.prepare(extractMessage())).code).toBe(
      'contract_mismatch'
    )
    const output = plainText()
    expect(thrown(() => runtime.prepare(output))).toMatchObject({
      code: 'contract_mismatch',
      operation: 'prepare'
    })
    expect(
      thrown(() => runtime.compile(recipe).withOutput(output))
    ).toMatchObject({
      code: 'contract_mismatch',
      operation: 'withOutput'
    })
  } finally {
    runtime.dispose()
  }
})

test('host outputs validate the input schema and limits without transferring a document', async () => {
  const bytes = moduleBytes(
    'trap',
    protocolId,
    false,
    {},
    {
      ...limits,
      inputBytes: 1,
      document: { ...documentLimits, sourceBytes: 1 }
    }
  )
  using runtime = await createRuntimeWithSchema(bytes, schema)
  const calls: string[] = []
  using processor = runtime.prepare(
    createAst(schema).map(document => {
      calls.push(document.source.text)
      return document
    })
  )

  expect(() => runtime.prepare(createAst(customSchema))).toThrow(
    /different schema/
  )
  const unknown = createDocument({
    schema: customSchema,
    input: {
      source: 'x',
      children: [
        {
          kind: 'example.token',
          span: { start: 0, end: 1 },
          data: { value: 3 }
        }
      ]
    }
  })
  const large = createDocument({
    schema,
    input: { source: '猫', children: [] }
  })
  expect(thrown(() => processor.process(unknown))).toMatchObject({
    code: 'invalid_document',
    operation: 'process',
    path: '$.children[0]'
  })
  expect(thrown(() => processor.process(large))).toMatchObject({
    code: 'resource_limit',
    operation: 'process',
    resource: 'source_bytes',
    limit: 1,
    actual: 3
  })
  expect(thrown(() => processor.process({} as never)).code).toBe(
    'invalid_document'
  )
  expect(calls).toEqual([])

  const document = createDocument({
    schema,
    input: { source: 'x', children: [] }
  })
  expect(processor.process(document)).toBe(document)
  expect(calls).toEqual(['x'])
})

const projectionOperations = {
  prepareParser: {
    name: 'prepareParser',
    export: 'prepare_parser',
    input: 'json',
    result: 'configuration',
    params: ['i32']
  },
  parsePrepared: {
    name: 'parsePrepared',
    export: 'parse_prepared',
    input: 'text',
    result: 'processing',
    params: ['i32', 'i32']
  },
  dropParser: {
    name: 'dropParser',
    export: 'drop_parser',
    input: 'text',
    result: 'configuration',
    params: ['i32']
  },
  configureProcessor: {
    name: 'configureProcessor',
    export: 'configure_processor',
    input: 'json',
    result: 'configuration',
    params: []
  },
  process: {
    name: 'process',
    export: 'process',
    input: 'document',
    result: 'processing',
    params: []
  }
} as const

test('prepared outputs own their decoder and operation descriptors', async () => {
  using runtime = await createRuntime(
    moduleBytes(composite(new Uint8Array(), [], [3]))
  )
  using grammar = runtime.compile(recipe)
  const job = {
    extension: processingExtension,
    operations: structuredClone(projectionOperations),
    request: { options: {} },
    decode: (value: unknown) => String(value)
  }

  const output = nativeOutput(job)
  Object.assign(job.request.options, { cycle: job.request })

  using parser = grammar.withOutput(output)
  using processor = runtime.prepare(output)
  job.decode = () => 'changed'

  expect(parser.parse('x')).toBe('3')
  Object.assign(job.operations.parsePrepared, { export: 'missing' })
  Object.assign(job.operations.process, { export: 'missing' })
  expect(parser.parse('x')).toBe('3')
  expect(
    processor.process(
      createDocument({ schema, input: { source: 'x', children: [] } })
    )
  ).toBe('3')
})

test('each combined projection must satisfy the parser and processor roles in either order', async () => {
  using runtime = await createRuntime(moduleBytes(frame()))
  using grammar = runtime.compile(recipe)
  const operations = structuredClone(projectionOperations)
  Object.assign(operations.parsePrepared, { params: ['i32', 'i64'] })
  Object.assign(operations.process, { input: 'text' })
  const bad = nativeOutput({
    extension: processingExtension,
    operations,
    request: {},
    decode: value => value
  })
  const good = plainText()

  for (const output of [bad, combine({ good, bad }), combine({ bad, good })]) {
    expect(thrown(() => grammar.withOutput(output))).toMatchObject({
      code: 'invalid_request',
      cause: { operation: 'parsePrepared' }
    })

    expect(thrown(() => runtime.prepare(output))).toMatchObject({
      code: 'invalid_request',
      cause: { operation: 'process' }
    })
  }
})

test('processor operations must have distinct exports even with identical Wasm signatures', async () => {
  using runtime = await createRuntime(moduleBytes(frame()))
  const output = nativeOutput({
    extension: processingExtension,
    operations: {
      ...projectionOperations,
      process: {
        ...projectionOperations.process,
        export: 'configure_processor'
      }
    },
    request: {},
    decode: value => value
  })

  expect(thrown(() => runtime.prepare(output))).toMatchObject({
    code: 'invalid_request',
    cause: { operation: 'process' }
  })
})

test('the SDK runs a host-registered extension with its own response format', async () => {
  const extension = {
    name: 'example.statistics',
    id: 'statistics-v1',
    exports: {
      configure_processor: { params: [], results: ['i32'] },
      process: { params: [], results: ['i32'] }
    }
  } as const
  const configure = {
    name: 'configureStatistics',
    export: 'configure_processor',
    input: 'json',
    params: []
  } as const
  const statistics = {
    name: 'statistics',
    export: 'process',
    input: 'text',
    params: []
  } as const

  const bytes = moduleBytes(
    JSON.stringify({ ok: { headings: 3 } }),
    protocolId,
    true,
    {
      [extension.name]: extension.id
    }
  )
  const runtime = await createRuntimeWithSchema(bytes, schema, {
    extensions: [extension]
  })

  try {
    expect(runtime.supportsExtension(extension)).toBe(true)
    expect(runtime.supportsExtension(processingExtension)).toBe(false)
    const session = runtime.openExtension(extension, configure, {})
    const request = Object.defineProperty({}, 'source', {
      get() {
        throw new Error('non-enumerable source read after encoding')
      }
    })
    session.call(configure, request, () => undefined)

    const failure = new Error('decoder failed')
    expect(
      thrown(() =>
        session.call(statistics, '', () => {
          throw failure
        })
      )
    ).toMatchObject({
      code: 'transport_error',
      operation: statistics.name,
      cause: failure
    })

    const result = session.call(statistics, '# Heading', value => {
      if (
        typeof value !== 'object' ||
        value === null ||
        !('headings' in value) ||
        typeof value.headings !== 'number'
      ) {
        throw new TypeError('Expected heading count')
      }

      return value.headings
    })

    expect(result).toBe(3)
    expect(
      thrown(() =>
        session.call({ ...statistics, export: 'parse' }, '', value => value)
      ).code
    ).toBe('invalid_request')

    const grammar = runtime.compile(recipe)
    const wrongId = { ...extension, id: 'statistics-v2' }
    const baseConfigure = { ...configure, export: 'configure_grammar' }
    const reserved = {
      name: 'prepareStatistics',
      export: 'parse',
      input: 'json',
      params: ['i32']
    } as const

    for (const [candidate, code] of [
      [wrongId, 'contract_mismatch'],
      [extension, 'invalid_request']
    ] as const) {
      expect(
        thrown(() => runtime.openExtension(candidate, baseConfigure, {}))
      ).toMatchObject({ code, operation: baseConfigure.name })

      const output = nativeOutput({
        extension: candidate,
        operations: {
          configureProcessor: { ...baseConfigure, result: 'configuration' },
          process: { ...statistics, input: 'document', result: 'processing' },
          prepareParser: { ...reserved, result: 'configuration' },
          parsePrepared: {
            name: 'read',
            export: 'process',
            result: 'processing',
            input: 'text',
            params: ['i32', 'i32']
          },
          dropParser: {
            name: 'drop',
            export: 'process',
            result: 'configuration',
            input: 'text',
            params: ['i32']
          }
        },
        request: {},
        decode: value => value
      })

      expect(thrown(() => grammar.withOutput(output))).toMatchObject({
        code,
        operation: 'withOutput',
        cause: { code, operation: reserved.name }
      })
      expect(thrown(() => runtime.prepare(output))).toMatchObject({
        code,
        operation: 'prepare',
        cause: { code, operation: baseConfigure.name }
      })
    }

    runtime.dispose()
    expect(
      thrown(() => session.call(statistics, '', value => value)).code
    ).toBe('disposed')
  } finally {
    runtime.dispose()
  }
})

test('malformed successful documents are rejected before ownership and dispose the transport', async () => {
  for (const offset of [4, 8, 12, 16, 18, 20, 22, 24, 28, 32, 36]) {
    const reply = frame(true)
    reply[offset] = reply[offset]! ^ 255
    const runtime = await createRuntimeWithSchema(
      moduleBytes(reply),
      customSchema
    )

    const parser = runtime.compile(recipe).withOutput(createAst(runtime.schema))
    expect(thrown(() => parser.parse('x')).code).toBe('transport_error')
    expect(thrown(() => parser.parse('x')).code).toBe('disposed')
    runtime.dispose()
  }
})

test('prepared parsing validates native results and shares the requested AST with host consumers', async () => {
  const extraction = {
    attachments: [],
    citations: [],
    messageMarkdown: 'x',
    references: {
      channelLinks: [],
      embeddings: [],
      groupMentions: [],
      mentions: []
    }
  }

  const result = {
    document: { source: 'x', children: [] },
    results: [extraction, 'x']
  }

  const runtime = await createRuntime(
    moduleBytes(composite(frame(), [], result.results))
  )

  const ast = createAst(schema)
  const outputs = runtime
    .compile(recipe)
    .withOutput(
      combine({
        references: extractMessage(),
        text: plainText(),
        ast,
        host: ast.map(doc => doc)
      })
    )
    .parse('x')
  expect(outputs.ast).toBe(outputs.host)
  expect(outputs.ast.children).toEqual(result.document.children)
  expect(outputs.references).toEqual(extraction)
  expect(outputs.text).toBe('x')

  runtime.dispose()

  for (const invalid of [
    JSON.stringify({ ok: result }),
    composite(new Uint8Array(), [], result.results),
    composite(frame(), [0], result.results),
    composite(frame(), [], [extraction])
  ]) {
    const runtime = await createRuntime(moduleBytes(invalid))

    const grammar = runtime.compile(recipe)
    const sibling = grammar.withOutput(ast)
    const parser = grammar.withOutput(
      combine({
        references: extractMessage(),
        text: plainText(),
        ast
      })
    )
    const process = () => parser.parse('x')
    expect(thrown(process).code).toBe('transport_error')
    expect(thrown(process).code).toBe('disposed')
    expect(thrown(() => sibling.parse('x')).code).toBe('disposed')
    runtime.dispose()
  }
})

test('processors accept only native result sections and isolate malformed replies', async () => {
  const document = createDocument({
    schema,
    input: { source: 'x', children: [] }
  })

  for (const invalid of [
    JSON.stringify({ ok: ['x'] }),
    composite(frame(), [], ['x']),
    composite(new Uint8Array(), [], [])
  ]) {
    using runtime = await createRuntime(moduleBytes(invalid))
    const renderer = plainText()
    let calls = 0
    const ast = createAst(schema)
    const output = combine({ document: ast.map(() => calls++), text: renderer })
    using first = runtime.prepare(output)
    using second = runtime.prepare(output)
    using host = runtime.prepare(ast)

    expect(thrown(() => first.process(document))).toMatchObject({
      code: 'transport_error',
      operation: 'process'
    })
    expect(thrown(() => first.process({} as never)).code).toBe('disposed')
    expect(thrown(() => second.process(document)).code).toBe('transport_error')
    expect(calls).toBe(0)
    expect(host.process(document)).toBe(document)
  }
})

test('projection decoders must finish synchronously before host transforms', async () => {
  using runtime = await createRuntime(
    moduleBytes(composite(new Uint8Array(), [], [3]))
  )
  using grammar = runtime.compile(recipe)
  const document = createDocument({
    schema,
    input: { source: 'x', children: [] }
  })
  let calls = 0
  const output = nativeOutput({
    extension: processingExtension,
    operations: projectionOperations,
    request: {},
    // @ts-expect-error JavaScript extensions can still return a promise.
    decode: async () => {
      throw new Error('late')
    }
  }).map(() => ++calls)
  using parser = grammar.withOutput(output)
  using processor = runtime.prepare(output)

  expect(thrown(() => parser.parse('x'))).toMatchObject({
    code: 'transport_error',
    operation: 'parse',
    cause: expect.any(TypeError)
  })
  expect(thrown(() => processor.process(document))).toMatchObject({
    code: 'transport_error',
    operation: 'process',
    cause: expect.any(TypeError)
  })
  expect(calls).toBe(0)
})

test('projection decoders can reenter the session after a failed decode', async () => {
  const document = createDocument({
    schema,
    input: { source: 'x', children: [] }
  })

  for (const operation of ['parse', 'process'] as const) {
    using runtime = await createRuntime(
      moduleBytes(composite(new Uint8Array(), [], [3]))
    )
    let calls = 0
    const failure = new TypeError('Expected text')
    const output = nativeOutput({
      extension: processingExtension,
      operations: projectionOperations,
      request: {},
      decode(value, source): string {
        calls++
        if (calls === 1) throw failure
        if (calls === 2) return run() + ':' + String(value)
        return source + ':' + String(value)
      }
    })

    using grammar = runtime.compile(recipe)
    using parser = grammar.withOutput(output)
    using processor = runtime.prepare(output)
    const run = (): string =>
      operation === 'parse' ? parser.parse('x') : processor.process(document)

    expect(thrown(run)).toMatchObject({
      code: 'transport_error',
      operation,
      cause: failure
    })
    expect(run()).toBe('x:3:3')
  }
})

test('invalid extension values fail before host transforms and preserve the session', async () => {
  const document = createDocument({
    schema,
    input: { source: 'x', children: [] }
  })

  for (const output of [plainText(), extractMessage()]) {
    using runtime = await createRuntime(
      moduleBytes(composite(new Uint8Array(), [], [null]))
    )
    let calls = 0
    const mapped = output.map(() => ++calls)
    using grammar = runtime.compile(recipe)
    using parser = grammar.withOutput(mapped)
    using processor = runtime.prepare(mapped)

    for (let i = 0; i < 2; i++) {
      expect(thrown(() => parser.parse('x')).code).toBe('transport_error')
      expect(thrown(() => processor.process(document)).code).toBe(
        'transport_error'
      )
    }

    expect(calls).toBe(0)
  }
})

test('a trap discards the affected instance and allows another request', async () => {
  const runtime = await createRuntime(moduleBytes('trap'))

  try {
    const renderer = plainText()
    const parser = runtime.compile(recipe).withOutput(renderer)
    using processor = runtime.prepare(renderer)
    const document = createDocument({
      schema,
      input: { source: '', children: [] }
    })
    for (let call = 0; call < 2; call++) {
      expect(thrown(() => parser.parse('text')).code).toBe('transport_error')
      expect(thrown(() => processor.process(document))).toMatchObject({
        code: 'transport_error',
        operation: 'process'
      })
    }
  } finally {
    runtime.dispose()
  }
})

test('host bounds requests before transport and preserves operation details on reusable instances', async () => {
  expect(documentLimits).toEqual(coreDocumentLimits)
  const runtime = await createRuntime(
    moduleBytes(composite(new Uint8Array(), [], ['rendered']))
  )
  using renderer = runtime.prepare(plainText())
  let reads = 0

  const document = Object.defineProperty({ children: [] }, 'source', {
    enumerable: true,

    get() {
      reads++
      return ''
    }
  })

  expect(thrown(() => renderer.process(document as never))).toMatchObject({
    code: 'invalid_document',
    operation: 'process'
  })

  expect(reads).toBe(0)

  expect(
    thrown(() => renderer.process({ source: '\ud800', children: [] } as never))
  ).toMatchObject({ code: 'invalid_document', operation: 'process' })

  expect(
    renderer.process(
      createDocument({ schema, input: { source: '', children: [] } })
    )
  ).toBe('rendered')
  runtime.dispose()

  const parsing = await createRuntime(moduleBytes(frame()))

  const parser = parsing.compile(recipe).withOutput(createAst(parsing.schema))

  for (const source of [
    'x'.repeat(documentLimits.sourceBytes + 1),
    '猫'.repeat(Math.floor(documentLimits.sourceBytes / 3) + 1)
  ]) {
    expect(thrown(() => parser.parse(source))).toMatchObject({
      code: 'resource_limit',
      resource: 'source_bytes',
      operation: 'parse'
    })
  }

  expect(parser.parse('x').source.text).toBe('x')
  parsing.dispose()
})
