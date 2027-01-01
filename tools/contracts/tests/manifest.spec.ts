import { expect, test } from 'bun:test'

import { parsePayloadLayout } from '../model/binary.ts'
import {
  parseArtifactManifest,
  parseArtifactMetadata,
  parseCoreManifest,
  parseNodeManifest,
  parseParserManifest
} from '../model/manifest.ts'
import { documentFormat } from './document-format.ts'
import { object, operationSchema, ref, schema } from './fixtures.ts'

test('frame declarations preserve field order and reject unsupported encodings', () => {
  const limits = { sourceBytes: 10, payloadBytes: 50, nodes: 10, depth: 3 }
  const parse = (format: unknown) =>
    parseCoreManifest({ documentFormat: format, limits })
  expect(parse(documentFormat)).toEqual({ documentFormat, limits })

  for (const [key, value] of Object.entries({
    magic: 'TFM',
    replyMagic: documentFormat.magic,
    byteOrder: 'big',
    integer: 'i64',
    float: 'f32',
    root: 65536,
    sourceText: -1,
    maxLayoutDepth: 0,
    maxLayoutKinds: 65_535,
    externalSource: 0x1_0000_0000,
    markers: ['open', 'open'],
    header: [
      ['count', 32],
      ['count', 32]
    ],
    record: [['kind', 24]],
    reply: [['invalid-name', 32]],
    sections: [...documentFormat.sections].reverse(),
    replySections: ['document', 'results']
  })) {
    expect(() => parse({ ...documentFormat, [key]: value })).toThrow(
      '$.documentFormat.' + key
    )
  }
})

test('layout depth counts the root and the referenced value once', () => {
  const nodes = {
    item: {
      schema: schema('Item', object({ value: ref('Value') }), [
        { name: 'Value', shape: { kind: 'string' } }
      ])
    }
  }
  const payload = [['item', { object: [['value', 'string']] }]] as const
  const parse = (maxLayoutDepth: number) =>
    parsePayloadLayout(payload, nodes, { ...documentFormat, maxLayoutDepth })

  expect(parse(2)).toEqual(payload)
  expect(() => parse(1)).toThrow('$.payloadLayout')
})

test('parent constraints are nonempty, unique and independent of declaration order', () => {
  const parse = (parents: string[]) =>
    parseNodeManifest({
      nodes: {
        cell: {
          group: 'table',
          schema: schema('Cell', { kind: 'string' }),
          structure: { role: 'structural', children: { kind: 'leaf' }, parents }
        }
      }
    }).nodes.cell!.structure.parents

  expect(parse(['row', 'header'])).toEqual(['header', 'row'])

  for (const invalid of [[], [''], ['row', 'row']]) {
    expect(() => parse(invalid)).toThrow('$.nodes.cell.structure.parents')
  }
})

test('node placement rejects invalid local rules before generating bindings', () => {
  const parse = (children: unknown) =>
    parseNodeManifest({
      nodes: {
        row: {
          group: 'table',
          schema: schema('Row', object({})),
          structure: { role: 'block', children }
        }
      }
    }).nodes.row!.structure.children

  const sequence = {
    kind: 'sequence' as const,
    prefix: ['cell', 'cell'],
    rest: 'other'
  }

  expect(parse(sequence)).toEqual(sequence)

  for (const [children, field] of [
    [{ kind: 'roles', roles: [], nonempty: true }, 'roles'],
    [{ kind: 'types', types: [], nonempty: true }, 'types'],
    [{ kind: 'types', types: [''], nonempty: false }, 'types[0]'],
    [{ ...sequence, prefix: ['cell', ''] }, 'prefix[1]'],
    [{ ...sequence, rest: '' }, 'rest'],
    [{ ...sequence, arityField: '' }, 'arityField'],
    [{ kind: 'leaf', arityField: 'cells' }, 'arityField']
  ] as const) {
    expect(() => parse(children)).toThrow(
      '$.nodes.row.structure.children.' + field
    )
  }
})

test('manifest loading validates contracts before generators observe them', () => {
  const source = {
    nodes: {
      text: {
        group: 'commonmark',
        schema: schema('Text', { kind: 'string' }),
        structure: { role: 'inline', children: { kind: 'leaf' } }
      }
    }
  }

  expect<unknown>(parseNodeManifest(source)).toEqual(source)
  const wrongRole = structuredClone(source)
  wrongRole.nodes.text.structure.role = 'unknown'

  expect(() => parseNodeManifest(wrongRole)).toThrow(
    '$.nodes.text.structure.role'
  )

  const wrongSchema = structuredClone(source)
  Object.assign(wrongSchema.nodes.text.schema.shape, { kind: 'missing' })
  expect(() => parseNodeManifest(wrongSchema)).toThrow('$.nodes.text.schema')

  expect(() => parseNodeManifest({ nodes: { text: null } })).toThrow(
    '$.nodes.text'
  )
})

test('artifact metadata has one checked limits and provenance boundary', () => {
  const value = {
    contractId: 'contract',
    provenance: { sourceFingerprint: 'source' },
    limits: {
      inputBytes: 100,
      outputBytes: 100,
      memoryBytes: 65536,
      document: { sourceBytes: 10, payloadBytes: 50, nodes: 10, depth: 3 }
    }
  }

  expect(parseArtifactMetadata(value)).toEqual(value)
  expect(() =>
    parseArtifactMetadata({
      ...value,
      limits: { ...value.limits, memoryBytes: 65537 }
    })
  ).toThrow('$.limits.memoryBytes')
  value.limits.document.depth = 0.5
  expect(() => parseArtifactMetadata(value)).toThrow('$.limits.document.depth')
})

test('the parser manifest carries shared schemas and ABI without artifact metadata', () => {
  const source = {
    documentFormat,
    abi: {
      parseModes: { document: 0, inline: 1 },
      error: schema('Error', { kind: 'string' }),
      operations: {
        configureGrammar: {
          export: 'configure_grammar',
          input: 'json',
          params: [],
          result: 'configuration',
          configuration: true,
          requestSchema: 'GrammarConfiguration'
        }
      },
      exports: { configure_grammar: { params: [], results: ['i32'] } }
    },
    schemas: {
      GrammarConfiguration: operationSchema(
        'GrammarConfiguration',
        { kind: 'string' },
        'request'
      )
    },
    grammarCatalog: schema('GrammarCatalog', object({}))
  }

  expect<unknown>(parseParserManifest(source)).toEqual(source)

  for (const inline of [0, -1, 0x100000000]) {
    const invalid = structuredClone(source)
    invalid.abi.parseModes.inline = inline
    expect(() => parseParserManifest(invalid)).toThrow('$.abi.parseModes')
  }

  const broken = structuredClone(source)
  broken.abi.operations.configureGrammar.requestSchema = 'missing'
  expect(() => parseParserManifest(broken)).toThrow(
    '$.abi.operations.configureGrammar.requestSchema'
  )
})

test('ABI manifests reject unsupported values and inconsistent operation references', () => {
  const source = {
    documentFormat,
    contractId: 'contract',
    provenance: { sourceFingerprint: 'source' },
    nodes: {},
    payloadLayout: [],
    processingOperations: ['render'],
    processingLimits: {},
    processing: {},
    limits: {
      inputBytes: 100,
      outputBytes: 100,
      memoryBytes: 65536,
      document: { sourceBytes: 10, payloadBytes: 50, nodes: 10, depth: 3 }
    },
    abi: {
      parseModes: { document: 0, inline: 1 },
      error: schema('Error', { kind: 'string' }),
      operations: {
        render: {
          export: 'render',
          input: 'json',
          params: ['i32'],
          result: 'text',
          configuration: false
        }
      },
      exports: { render: { params: ['i32'], results: ['i32'] } }
    }
  }

  expect<unknown>(parseArtifactManifest(source)).toEqual(source)

  const nodes = {
    badge: {
      group: 'example',
      schema: schema('Badge', { kind: 'string' }),
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  }

  const payloadLayout = [['badge', 'string']] as const

  expect(
    parseArtifactManifest({ ...source, nodes, payloadLayout }).payloadLayout
  ).toEqual(payloadLayout)

  for (const invalid of [[], [['badge', 'boolean']], [['other', 'string']]]) {
    expect(() =>
      parseArtifactManifest({ ...source, nodes, payloadLayout: invalid })
    ).toThrow('$.payloadLayout')
  }

  const unsupported = structuredClone(source)
  unsupported.abi.operations.render.result = 'unknown'

  expect(() => parseArtifactManifest(unsupported)).toThrow(
    '$.abi.operations.render.result'
  )

  const missing = structuredClone(source)
  missing.abi.operations.render.export = 'missing'

  expect(() => parseArtifactManifest(missing)).toThrow(
    '$.abi.operations.render.export'
  )

  const mismatched = structuredClone(source)
  mismatched.abi.exports.render.params = []

  expect(() => parseArtifactManifest(mismatched)).toThrow(
    '$.abi.operations.render.export'
  )

  const signature = structuredClone(source)
  signature.abi.exports.render.results = ['f64']

  expect(() => parseArtifactManifest(signature)).toThrow(
    '$.abi.exports.render.results[0]'
  )

  const configuration = structuredClone(source)
  configuration.abi.operations.render.configuration = true

  expect(() => parseArtifactManifest(configuration)).toThrow(
    '$.abi.operations.render.configuration'
  )

  const direction = {
    ...source,
    processing: { Options: schema('Options', { kind: 'string' }) }
  }
  expect(() => parseArtifactManifest(direction)).toThrow(
    '$.processing.Options.directions'
  )
})

test('processing schemas resolve per operation and reject disconnected roots', () => {
  const helper = { name: 'Helper', shape: { kind: 'string' } as const }

  const source = {
    documentFormat,
    contractId: 'contract',
    provenance: { sourceFingerprint: 'source' },
    nodes: {},
    payloadLayout: [],
    limits: {
      inputBytes: 100,
      outputBytes: 100,
      memoryBytes: 65536,
      document: { sourceBytes: 10, payloadBytes: 50, nodes: 10, depth: 3 }
    },
    abi: {
      parseModes: { document: 0, inline: 1 },
      error: schema('Error', { kind: 'string' }),
      operations: {
        process: {
          export: 'process',
          input: 'json',
          params: [],
          result: 'processing',
          configuration: false,
          requestSchema: 'Request',
          responseSchema: 'Response'
        }
      },
      exports: { process: { params: [], results: ['i32'] } }
    },
    processingOperations: ['process'],
    processingLimits: {},
    processing: {
      Request: operationSchema(
        'Request',
        object({ value: ref('Alias') }),
        'request',
        [{ name: 'Alias', shape: ref('Helper') }, helper]
      ),
      Helper: operationSchema('Helper', helper.shape, 'request'),
      Response: operationSchema('Response', { kind: 'boolean' }, 'response')
    }
  }

  expect<unknown>(parseArtifactManifest(source)).toEqual(source)

  for (const invalid of [-1, 0x1_0000_0000, 1.2, null]) {
    expect(() =>
      parseArtifactManifest({
        ...source,
        processingLimits: { originBytes: invalid }
      })
    ).toThrow('$.processingLimits.originBytes')
  }

  for (const field of ['requestSchema', 'responseSchema'] as const) {
    const missing = structuredClone(source)
    missing.abi.operations.process[field] = 'Missing'

    expect(() => parseArtifactManifest(missing)).toThrow(
      `$.abi.operations.process.${field}`
    )
  }

  const direction = structuredClone(source)
  direction.processing.Response.directions = ['request']

  expect(() => parseArtifactManifest(direction)).toThrow(
    '$.abi.operations.process.responseSchema'
  )

  const helperDirection = structuredClone(source)
  helperDirection.processing.Helper.directions = ['response']

  expect(() => parseArtifactManifest(helperDirection)).toThrow(
    '$.processing.Helper.directions'
  )

  const conflict = structuredClone(source)
  conflict.processing.Helper.shape = { kind: 'boolean' }
  expect(() => parseArtifactManifest(conflict)).toThrow(
    'Conflicting contract: Helper'
  )

  const incorrectName = structuredClone(source)
  incorrectName.processing.Request.name = 'Different'
  expect(() => parseArtifactManifest(incorrectName)).toThrow(
    '$.processing.Request.name'
  )

  const unreferenced = {
    ...source,
    processing: {
      ...source.processing,
      Unused: operationSchema('Unused', { kind: 'string' }, 'request')
    }
  }

  expect(() => parseArtifactManifest(unreferenced)).toThrow(
    '$.processing.Unused'
  )

  const unusedDefinition = {
    ...source,
    processing: {
      ...source.processing,
      Request: {
        ...source.processing.Request,
        shape: object({ value: { kind: 'string' } })
      }
    }
  }

  expect(() => parseArtifactManifest(unusedDefinition)).toThrow(
    '$.processing.Helper'
  )
})

test('the parser manifest checks both directions of a shared registration', () => {
  const operation = {
    export: 'parse',
    input: 'json',
    params: [],
    result: 'processing',
    configuration: false,
    requestSchema: 'Shared',
    projections: { text: { result: 'Shared' } }
  }
  const source = {
    documentFormat,
    abi: {
      parseModes: { document: 0, inline: 1 },
      error: schema('Error', { kind: 'string' }),
      operations: { parse: operation },
      exports: { parse: { params: [], results: ['i32'] } }
    },
    schemas: {
      Shared: operationSchema('Shared', { kind: 'string' }, [
        'request',
        'response'
      ])
    },
    grammarCatalog: schema('GrammarCatalog', object({}))
  }
  expect<unknown>(parseParserManifest(source)).toEqual(source)

  const wrong = structuredClone(source)
  wrong.schemas.Shared.directions = ['request']
  expect(() => parseParserManifest(wrong)).toThrow(
    '$.abi.operations.parse.projections.text.result'
  )

  for (const directions of [
    [],
    ['request', 'request'],
    ['response', 'request'],
    ['unknown']
  ]) {
    expect(() =>
      parseParserManifest({
        ...source,
        schemas: { Shared: { ...source.schemas.Shared, directions } }
      })
    ).toThrow('$.schemas.Shared.directions')
  }

  expect(() =>
    parseParserManifest({
      ...source,
      abi: {
        ...source.abi,
        operations: { parse: { ...operation, projections: {} } }
      }
    })
  ).toThrow('$.schemas.Shared.directions')
})
