import { expect, test } from 'bun:test'

import {
  extensionProtocol,
  runtimeParserProtocol
} from '../../../tools/contracts/model/abi.ts'
import { parsePayloadLayout } from '../../../tools/contracts/model/binary.ts'
import {
  parserProtocolId,
  semanticContractId
} from '../../../tools/contracts/model/identity.ts'
import type {
  ContractField,
  OperationSchema
} from '../../../tools/contracts/model/ir.ts'
import {
  type ParserManifest,
  resolveOperationSchemas
} from '../../../tools/contracts/model/manifest.ts'
import {
  nodes,
  payloadLayout,
  settings
} from '../../../tools/contracts/tests/conformance.ts'
import { documentFormat } from '../../../tools/contracts/tests/document-format.ts'
import {
  object,
  operationSchema,
  ref,
  schema,
  uint
} from '../../../tools/contracts/tests/fixtures.ts'

const text = { kind: 'string' } as const
const flag = { kind: 'boolean' } as const

test('the parser and extension fingerprints track their own operation schemas', () => {
  const parser: Omit<ParserManifest, 'grammarCatalog'> = {
    documentFormat,
    abi: {
      parseModes: { document: 0, inline: 1 },
      error: schema('Error', text),
      operations: {
        configureGrammar: {
          export: 'configure_grammar',
          input: 'json',
          result: 'configuration',
          configuration: true,
          params: [],
          requestSchema: 'Grammar'
        }
      },
      exports: { configure_grammar: { params: [], results: ['i32'] } }
    },
    schemas: { Grammar: operationSchema('Grammar', text, 'request') }
  }

  const reference = {
    documentFormat,
    abi: {
      ...parser.abi,
      operations: {
        ...parser.abi.operations,
        extract: {
          export: 'run_extraction',
          input: 'json',
          params: [],
          result: 'extraction',
          configuration: false,
          requestSchema: 'Extractor'
        }
      },
      exports: {
        ...parser.abi.exports,
        run_extraction: { params: [], results: ['i32'] }
      }
    } satisfies ParserManifest['abi'],
    nodes: { text: { schema: schema('Text', text) } },
    payloadLayout: [['text', 'string']] as const,
    grammarCatalog: { value: { plugins: ['text'] } },
    processing: {
      ...parser.schemas,
      Extractor: operationSchema('Extractor', text, 'request')
    }
  }

  const custom = {
    ...reference,
    nodes: {
      number: {
        schema: schema('Number', {
          kind: 'number',
          min: -Number.MAX_VALUE,
          max: Number.MAX_VALUE
        })
      }
    },
    payloadLayout: [['number', 'float']] as const,
    grammarCatalog: { value: { plugins: ['number'] } },
    processing: {
      ...reference.processing,
      Extractor: operationSchema('Extractor', flag, 'request')
    }
  }

  const baseline = parserProtocolId(parser)
  const extraction = new Set(['extract'])
  const reordered = {
    ...documentFormat,
    record: [...documentFormat.record].reverse()
  }

  expect(parserProtocolId({ ...parser, documentFormat: reordered })).not.toBe(
    baseline
  )

  const { operations, exports } = extensionProtocol(
    reference,
    new Set(['configureGrammar'])
  )
  expect(Object.keys(operations)).toEqual(['configureGrammar'])
  expect(exports).toEqual(parser.abi.exports)

  const extension = extensionProtocol(reference, extraction)
  expect(Object.keys(extension.exports)).toEqual(['run_extraction'])
  expect(extension.bindings.map(schema => schema.name)).toEqual(['Extractor'])
  expect(() => extensionProtocol(reference, new Set(['missing']))).toThrow(
    'Missing Wasm operation: missing'
  )
  expect(() =>
    extensionProtocol(
      { ...reference, abi: { ...reference.abi, exports: {} } },
      extraction
    )
  ).toThrow('Missing Wasm export: run_extraction')

  const memory: ParserManifest['abi']['exports'][string] = {
    params: [],
    results: ['i32']
  }
  const parserAbi = {
    ...parser.abi,
    exports: { ...parser.abi.exports, input_ptr: memory }
  }
  const runtime = runtimeParserProtocol(
    {
      ...reference,
      abi: {
        ...reference.abi,
        exports: { ...reference.abi.exports, input_ptr: memory }
      }
    },
    parserAbi
  )
  expect(runtime.abi).toEqual(parserAbi)
  expect(runtime.schemas).toEqual(parser.schemas)

  const changedCatalog = {
    ...reference,
    grammarCatalog: { value: { plugins: ['other'] } }
  }
  expect(semanticContractId(changedCatalog)).not.toBe(
    semanticContractId(reference)
  )
  expect(extensionProtocol(changedCatalog, extraction).id).toBe(
    extensionProtocol(reference, extraction).id
  )

  const differentFrame = { ...reference, documentFormat: reordered }
  expect(extensionProtocol(differentFrame, extraction).id).not.toBe(
    extensionProtocol(reference, extraction).id
  )
  expect(semanticContractId(differentFrame)).not.toBe(
    semanticContractId(reference)
  )

  const differentLayout = {
    ...reference,
    payloadLayout: [['text', 'uint']] as const
  }
  expect(semanticContractId(differentLayout)).not.toBe(
    semanticContractId(reference)
  )
  expect(extensionProtocol(differentLayout, extraction).id).toBe(
    extensionProtocol(reference, extraction).id
  )

  const differentMemory = { ...parser, limits: { memoryBytes: 131072 } }

  expect(parserProtocolId(differentMemory)).toBe(baseline)

  const bounded = { ...reference, processingLimits: { originBytes: 2048 } }
  const stricter = { ...reference, processingLimits: { originBytes: 1024 } }

  expect(extensionProtocol(bounded, extraction).id).not.toBe(
    extensionProtocol(stricter, extraction).id
  )
  expect(semanticContractId(bounded)).not.toBe(semanticContractId(stricter))

  expect(extensionProtocol(custom, extraction).id).not.toBe(
    extensionProtocol(reference, extraction).id
  )
  expect(semanticContractId(custom)).not.toBe(semanticContractId(reference))

  expect(
    parserProtocolId({
      ...parser,
      schemas: { Grammar: operationSchema('Grammar', flag, 'request') }
    })
  ).not.toBe(baseline)

  expect(
    extensionProtocol(
      {
        ...reference,
        processing: {
          ...reference.processing,
          Grammar: operationSchema('Grammar', flag, 'request')
        }
      },
      extraction
    ).id
  ).toBe(extensionProtocol(reference, extraction).id)

  const withProjection = {
    ...reference,
    abi: {
      ...reference.abi,
      operations: {
        ...reference.abi.operations,
        project: {
          export: 'project',
          input: 'document',
          params: [],
          result: 'processing',
          configuration: false,
          projections: { plan: { options: 'Extractor', result: 'Plan' } }
        }
      },
      exports: {
        ...reference.abi.exports,
        project: { params: [], results: ['i32'] }
      }
    } satisfies ParserManifest['abi'],
    processing: {
      ...reference.processing,
      Plan: operationSchema('Plan', text, 'response')
    }
  }
  const projected = extensionProtocol(withProjection, new Set(['project']))
  expect(projected.bindings.map(schema => schema.name)).toEqual(['Extractor'])

  const changedProjection = {
    ...withProjection,
    processing: {
      ...withProjection.processing,
      Plan: operationSchema('Plan', flag, 'response')
    }
  }

  const changedOptions = structuredClone(withProjection)
  changedOptions.processing.Extractor = operationSchema(
    'Extractor',
    flag,
    'request'
  )
  expect(extensionProtocol(changedOptions, new Set(['project'])).id).not.toBe(
    extensionProtocol(withProjection, new Set(['project'])).id
  )

  expect(
    extensionProtocol(changedProjection, new Set(['project'])).id
  ).not.toBe(extensionProtocol(withProjection, new Set(['project'])).id)
})

test('contract identity is independent of order and provenance but includes semantic changes', () => {
  const first = {
    documentFormat,
    abi: { exports: { parse: { params: ['i32'], results: ['i32'] } } },
    nodes: { text: { schema: schema('Text', text) } },
    payloadLayout: [['text', 'string']] as const,
    provenance: { sourceFingerprint: 'a' },
    contractId: 'unbound'
  }

  const second = {
    documentFormat,
    contractId: 'old',
    provenance: { sourceFingerprint: 'b' },
    nodes: first.nodes,
    payloadLayout: first.payloadLayout,
    abi: first.abi
  }

  expect(semanticContractId(first)).toBe(semanticContractId(second))

  const changed = structuredClone(first)
  changed.abi.exports.parse.params.push('i32')
  expect(semanticContractId(changed)).not.toBe(semanticContractId(first))
})

test('wire identity ignores schema documentation and unordered declarations', () => {
  const description: ContractField = {
    name: 'description',
    required: true,
    shape: text,
    description: 'A real field named description'
  }
  const flags = (values: string[]): ContractField => ({
    name: 'flags',
    required: true,
    shape: { kind: 'enum', values }
  })
  const original = {
    ...schema('Original', {
      kind: 'object',
      fields: [description, flags(['a', 'b'])]
    }),
    description: 'Old documentation'
  }

  const first = {
    documentFormat,
    abi: {},
    nodes: { text: { schema: original } },
    payloadLayout: [
      [
        'text',
        {
          object: [
            ['description', 'string'],
            ['flags', { variants: ['a', 'b'] }]
          ]
        }
      ]
    ] as const
  }
  const edited = { ...description, description: 'Edited field docs' }
  const renamed = {
    ...schema('Renamed', {
      kind: 'object',
      fields: [flags(['b', 'a']), edited]
    }),
    description: 'New documentation'
  }
  const second = { ...first, nodes: { text: { schema: renamed } } }
  expect(semanticContractId(first)).toBe(semanticContractId(second))

  edited.shape = flag
  expect(semanticContractId(first)).not.toBe(semanticContractId(second))
})

function settingsContract() {
  const request: OperationSchema = { ...settings, directions: ['request'] }

  return structuredClone({
    documentFormat,
    abi: { operations: { configure: { requestSchema: request.name } } },
    payloadLayout,
    nodes,
    processing: { [request.name]: request }
  })
}

test('wire identity counts serde defaults only where omission is allowed', () => {
  const contract = settingsContract()
  const original = semanticContractId(contract)
  const payload = contract.nodes['example.settings']!.schema.shape
  const input = contract.processing[settings.name]!.shape

  if (payload.kind !== 'object' || input.kind !== 'object') {
    throw new Error('Expected Settings records')
  }

  const enabled = (fields: ContractField[]) =>
    fields.find(field => field.name === 'enabled')!
  expect(enabled(payload.fields).required).toBe(true)
  expect(enabled(input.fields).required).toBe(false)

  enabled(payload.fields).default = false
  expect(semanticContractId(contract)).toBe(original)

  enabled(input.fields).default = false
  expect(semanticContractId(contract)).not.toBe(original)
})

test('limits on serialized fields affect identity even with identical TFMB layouts', () => {
  const contract = settingsContract()
  const original = semanticContractId(contract)
  const payload = contract.nodes['example.settings']!.schema.shape
  if (payload.kind !== 'object') throw new Error('Expected Settings record')

  const samples = payload.fields.find(field => field.name === 'samples')!.shape
  if (samples.kind !== 'array') throw new Error('Expected samples array')

  samples.maxItems = 3
  expect(
    parsePayloadLayout(payloadLayout, contract.nodes, documentFormat)
  ).toEqual(payloadLayout)

  expect(semanticContractId(contract)).not.toBe(original)
})

test('wire identity retains defaults, structural constraints, bounds and ABI parameter order', () => {
  const values = (maxItems: number) =>
    schema('Values', { kind: 'array', items: text, maxItems })
  const options = (enabled: boolean) =>
    operationSchema(
      'Options',
      {
        kind: 'object',
        fields: [
          { name: 'enabled', shape: flag, required: false, default: enabled }
        ]
      },
      'request'
    )

  const first = {
    documentFormat,
    abi: {
      exports: { parse: { params: ['i32', 'i64'] } },
      operations: { configure: { requestSchema: 'Options' } }
    },
    payloadLayout: [['value', { array: 'string' }]] as const,
    nodes: {
      value: {
        schema: values(5),
        structure: { role: 'inline' }
      }
    },
    processing: { Options: options(true) }
  }

  for (const change of [
    (value: typeof first) => {
      value.abi.exports.parse.params.reverse()
    },
    (value: typeof first) => {
      value.nodes.value.schema = values(6)
    },
    (value: typeof first) => {
      value.nodes.value.structure.role = 'block'
    },
    (value: typeof first) => {
      value.processing.Options = options(false)
    }
  ]) {
    const changed = structuredClone(first)
    change(changed)

    expect(semanticContractId(first)).not.toBe(semanticContractId(changed))
  }
})

test('renaming a contract root and its bounded storage type leaves wire identity unchanged', () => {
  const first = {
    documentFormat,
    abi: { operations: { configure: { requestSchema: 'Before' } } },
    nodes: {},
    payloadLayout: [],
    processing: { Before: operationSchema('Before', uint('uint8'), 'request') }
  }

  const second = {
    documentFormat,
    abi: { operations: { configure: { requestSchema: 'After' } } },
    nodes: {},
    payloadLayout: [],
    processing: {
      After: operationSchema('After', uint('uint16', 0, 255), 'request')
    }
  }

  expect(semanticContractId(first)).toBe(semanticContractId(second))

  expect(
    semanticContractId({
      ...second,
      abi: { operations: { configure: { responseSchema: 'After' } } },
      processing: {
        After: operationSchema('After', uint('uint16', 0, 255), 'response')
      }
    })
  ).not.toBe(semanticContractId(first))
})

test('wire identity binds request and response shapes to their operations', () => {
  const manifest = {
    documentFormat,
    abi: {
      operations: {
        first: {
          requestSchema: 'FirstRequest',
          responseSchema: 'FirstResponse'
        },
        second: {
          requestSchema: 'SecondRequest',
          responseSchema: 'SecondResponse'
        }
      }
    },
    nodes: {},
    payloadLayout: [],
    processing: {
      FirstRequest: operationSchema('FirstRequest', text, 'request'),
      SecondRequest: operationSchema('SecondRequest', flag, 'request'),
      FirstResponse: operationSchema('FirstResponse', text, 'response'),
      SecondResponse: operationSchema('SecondResponse', flag, 'response')
    }
  }

  for (const field of ['requestSchema', 'responseSchema'] as const) {
    const swapped = structuredClone(manifest)
    const { first, second } = swapped.abi.operations
    const previous = first[field]
    first[field] = second[field]
    second[field] = previous

    expect(semanticContractId(swapped)).not.toBe(semanticContractId(manifest))
  }

  const unresolved = structuredClone(manifest)
  unresolved.abi.operations.first.requestSchema = 'Missing'

  expect(() => semanticContractId(unresolved)).toThrow(
    '$.abi.operations.first.requestSchema'
  )
})

const optionsWithHelper = (name: string) =>
  operationSchema(
    'Options',
    object({ value: ref(name) }, ['value']),
    'request',
    [{ name, shape: text }]
  )

test('reachable helper roots do not add wire semantics or make type names significant', () => {
  const manifest = {
    documentFormat,
    abi: { operations: { configure: { requestSchema: 'Options' } } },
    nodes: {},
    payloadLayout: [],
    processing: {
      Options: optionsWithHelper('Helper'),
      Helper: operationSchema('Helper', text, 'request')
    }
  }

  const renamed = {
    ...manifest,
    processing: {
      Options: optionsWithHelper('Renamed'),
      Renamed: operationSchema('Renamed', text, 'request')
    }
  }

  expect(semanticContractId(renamed)).toBe(semanticContractId(manifest))

  expect(
    semanticContractId({
      ...manifest,
      processing: { Options: manifest.processing.Options }
    })
  ).toBe(semanticContractId(manifest))
})

test('operation schema registrations match their keys, definitions and reachable directions', () => {
  const options = optionsWithHelper('Helper')
  const manifest = {
    documentFormat,
    abi: { operations: { configure: { requestSchema: 'Options' } } },
    nodes: {},
    payloadLayout: []
  }

  const identity = (helper: OperationSchema) =>
    semanticContractId({
      ...manifest,
      processing: { Options: options, Helper: helper }
    })

  expect(() => identity(operationSchema('Other', text, 'request'))).toThrow(
    '$.processing.Helper.name'
  )
  expect(() => identity(operationSchema('Helper', flag, 'request'))).toThrow(
    'Conflicting contract: Helper'
  )
  expect(() =>
    identity(operationSchema('Helper', text, ['request', 'response']))
  ).toThrow('$.processing.Helper.directions')

  const unused = operationSchema('Unused', text, 'request')
  expect(() =>
    semanticContractId({
      ...manifest,
      processing: {
        Options: {
          ...options,
          definitions: [...options.definitions, { name: 'Unused', shape: text }]
        },
        Unused: unused
      }
    })
  ).toThrow('$.processing.Unused')
})

test('operation subsets keep only the selected directions of shared types and their helpers', () => {
  const shared = operationSchema(
    'Shared',
    object({ value: ref('Helper') }),
    ['request', 'response'],
    [{ name: 'Helper', shape: text }]
  )
  const helper = operationSchema('Helper', text, ['request', 'response'])
  const send = { requestSchema: 'Shared' }
  const receive = { responseSchema: 'Shared' }
  const project = { projections: { value: { result: 'Shared' } } }
  const manifest = {
    documentFormat,
    abi: { operations: { send, receive, project } },
    nodes: {},
    payloadLayout: [],
    processing: { Shared: shared, Helper: helper }
  }

  expect(() => semanticContractId(manifest)).not.toThrow()
  expect(
    resolveOperationSchemas({ send }, manifest.processing).schemas
  ).toEqual({
    Shared: { ...shared, directions: ['request'] },
    Helper: { ...helper, directions: ['request'] }
  })

  for (const read of [receive, project]) {
    expect(
      resolveOperationSchemas({ read }, manifest.processing).schemas
    ).toEqual({
      Shared: { ...shared, directions: ['response'] },
      Helper: { ...helper, directions: ['response'] }
    })
  }

  expect(
    resolveOperationSchemas({ send, receive }, manifest.processing).schemas
  ).toEqual(manifest.processing)
  expect(shared.directions).toEqual(['request', 'response'])
  expect(helper.directions).toEqual(['request', 'response'])

  expect(() =>
    semanticContractId({ ...manifest, abi: { operations: { send } } })
  ).toThrow('$.processing.Shared.directions')
})
