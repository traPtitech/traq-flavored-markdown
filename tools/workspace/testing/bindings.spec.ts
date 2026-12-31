import path from 'node:path'

import { defineNode } from '@traq-flavored-markdown/core'
import {
  definitions,
  schema as sdkSchema
} from '@traq-flavored-markdown/profile-traq/nodes'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import { nativeContractId } from '../../../packages/runtimes/traq/scripts/native-contract.js'
import { nodeContractsDirectory } from '../../../packages/runtimes/traq/scripts/node-contracts.js'
import { processingContract } from '../../../packages/runtimes/traq/scripts/processing-contract.js'
import { parserContractDirectory } from '../../../packages/sdk/scripts/parser-contract.js'
import {
  parseProjectionContract,
  readProjectionContract,
  validateProjectionRoles
} from '../../../packages/sdk/scripts/projection-contract.js'
import { goNodes } from '../../contracts/emitters/go/nodes.js'
import type { ResolvedSchema } from '../../contracts/model/ir.js'
import { parseArtifactManifest } from '../../contracts/model/manifest.js'
import { nodeModule } from '../../contracts/model/nodes.js'
import { parseSchema } from '../../contracts/model/read-schema.js'
import { type Shape, expandSchema } from '../../contracts/model/schema.js'
import { documentFormat } from '../../contracts/tests/document-format.js'
import { object, ref, schema } from '../../contracts/tests/fixtures.js'

const manifest = parseArtifactManifest(
  await file(path.join(nodeContractsDirectory(), 'contracts.json')).json()
)

const projection = await readProjectionContract(parserContractDirectory())

test('the projection contract requires a complete role set and distinct document modes', () => {
  const missing = structuredClone(projection)
  delete missing.roles.dropParser
  expect(() => parseProjectionContract(missing)).toThrow('$.roles')

  const duplicate = structuredClone(projection)
  duplicate.modes.plain = duplicate.modes.omit
  expect(() => parseProjectionContract(duplicate)).toThrow('$.modes')

  const invalid = structuredClone(projection)
  Object.assign(invalid.roles.parsePrepared!, { params: ['i64', 'i32'] })
  expect(() => parseProjectionContract(invalid)).toThrow(
    '$.roles.parsePrepared.params'
  )
})

test('the runtime must implement exactly the SDK projection roles', () => {
  validateProjectionRoles(manifest, projection.roles)
  const validate = (value: typeof manifest) =>
    validateProjectionRoles(value, projection.roles)
  const missing = structuredClone(manifest)
  missing.processingOperations = missing.processingOperations.filter(
    name => name !== 'dropParser'
  )

  expect(() => validate(missing)).toThrow('dropParser')

  const extra = structuredClone(manifest)
  extra.processingOperations.push('parse')
  expect(() => validate(extra)).toThrow('parse')

  const swapped = structuredClone(manifest)
  swapped.abi.operations.prepareParser!.input =
    swapped.abi.operations.dropParser!.input
  expect(() => validate(swapped)).toThrow('prepareParser')

  const arity = structuredClone(manifest)
  arity.abi.operations.parsePrepared!.params.pop()
  expect(() => validate(arity)).toThrow('parsePrepared')

  const wrongResult = structuredClone(manifest)
  Object.assign(wrongResult.abi.operations.process!, { result: 'document' })
  expect(() => validate(wrongResult)).toThrow('process')
})

function fieldOf(contract: ResolvedSchema, name: string) {
  if (contract.shape.kind !== 'object') {
    throw new Error(`Expected object contract: ${contract.name}`)
  }

  const field = contract.shape.fields.find(field => field.name === name)
  if (!field) throw new Error(`Missing field: ${contract.name}.${name}`)

  return field
}

test('the exported binary frame matches the reference and participates in native identity', () => {
  expect(manifest.documentFormat).toEqual(documentFormat)

  const changed = {
    ...manifest,
    documentFormat: {
      ...documentFormat,
      markers: [...documentFormat.markers].reverse()
    }
  }

  expect(nativeContractId(changed)).not.toBe(nativeContractId(manifest))
})

test('the native contract identifies node schemas across Wasm builds', () => {
  const baseline = nativeContractId(manifest)
  const changed = structuredClone(manifest)

  changed.provenance.sourceFingerprint += '-new-build'
  changed.abi.operations.parse!.export = 'other_wasm_export'
  changed.abi.operations.parse!.params = []
  delete changed.abi.operations.dropParser
  changed.limits.memoryBytes *= 2
  expect(nativeContractId(changed)).toBe(baseline)

  const link = changed.nodes['commonmark.link']!.schema
  fieldOf(link, 'destination').shape = { kind: 'string' }

  expect(nativeContractId(changed)).not.toBe(baseline)
})

test('parser and processor jobs agree with each other and the request union', () => {
  processingContract(manifest)
  const changed = structuredClone(manifest)
  const job = changed.abi.operations.process!.projections!.plainText!
  job.result = 'MessageExtraction'
  expect(() => processingContract(changed)).toThrow('plainText')
  job.result = 'Text'
  job.options = 'MessageExtractorOptions'
  changed.abi.operations.parsePrepared!.projections!.plainText!.options =
    job.options
  expect(() => processingContract(changed)).toThrow('plainText')
})

test('processing binds only declared operations and checks both job fields', () => {
  const { contracts, operations, extension } = processingContract(manifest)
  expect(Object.keys(operations).sort()).toEqual(
    [...manifest.processingOperations].sort()
  )
  expect(Object.keys(extension.exports).sort()).toEqual(
    [...new Set(Object.values(operations).map(op => op.export))].sort()
  )
  expect(contracts.definitions.has('Text')).toBe(false)
  expect(contracts.definitions.has('MessageExtraction')).toBe(true)

  for (const name of ['ParserOptions', 'ProcessorOptions']) {
    const changed = structuredClone(manifest)
    fieldOf(changed.processing[name]!, 'jobs').shape = {
      kind: 'array',
      items: { kind: 'string' }
    }
    expect(() => processingContract(changed)).toThrow(
      'Expected DocumentProjection jobs in ' + name
    )
  }
})

test('the native contract covers preparation and prepared execution', () => {
  const baseline = nativeContractId(manifest)
  const changed = structuredClone(manifest)
  fieldOf(changed.processing.ParserOptions!, 'document').shape = {
    kind: 'string'
  }
  expect(nativeContractId(changed)).not.toBe(baseline)

  const incomplete = structuredClone(manifest)
  delete incomplete.abi.operations.parsePrepared
  expect(nativeContractId(incomplete)).not.toBe(baseline)
})

function exampleObject(
  shape: Extract<Shape, { kind: 'object' }>
): Record<string, unknown> {
  return Object.fromEntries(
    shape.fields.map(field => [field.name, example(field.shape)])
  )
}

function example(shape: Shape): unknown {
  if (shape.kind === 'string') return 'value'
  if (shape.kind === 'integer' || shape.kind === 'number') return shape.min
  if (shape.kind === 'boolean') return false
  if (shape.kind === 'enum') return shape.values[0]
  if (shape.kind === 'literal') return shape.value
  if (shape.kind === 'nullable') return null
  if (shape.kind === 'array') return [example(shape.items)]
  if (shape.kind === 'union') {
    const [variant] = shape.variants
    if (!variant) throw new Error('Empty example union')

    return example(variant.object)
  }

  return exampleObject(shape)
}

test('generated optional TypeScript guards enforce every exported payload shape', () => {
  for (const [name, node] of Object.entries(manifest.nodes)) {
    const payload = expandSchema(node.schema)
    if (payload.kind !== 'object') {
      throw new Error(`Expected object payload: ${name}`)
    }

    const valid = exampleObject(payload)
    const check = Object.values(definitions).find(
      definition => definition.kind === name
    )?.validateData
    if (!check) throw new Error(`Missing generated validator: ${name}`)

    expect(check(valid)).toBeTruthy()
    expect(check({ ...valid, unexpected: true })).toBeFalsy()
    expect(check(null)).toBeFalsy()

    for (const field of payload.fields) {
      if (field.presence.kind !== 'required') continue

      const missing = { ...valid }
      delete missing[field.name]

      const wrongType = field.shape.kind === 'array' ? {} : []
      expect(check(missing)).toBeFalsy()
      expect(check({ ...valid, [field.name]: wrongType })).toBeFalsy()
      expect(check({ ...valid, [field.name]: undefined })).toBeFalsy()
    }
  }

  const reference = definitions.Reference.validateData
  const cell = definitions.Cell.validateData

  expect(
    !reference({
      type: 'other',
      id: 'u',
      label: '@u'
    })
  ).toBeTruthy()

  expect(!cell({ alignment: 'other' })).toBeTruthy()
})

test('schema extensions cannot change the SDK type guard or public definitions', () => {
  const candidate = { kind: 'forged', data: {}, span: { start: 0, end: 0 } }
  expect(sdkSchema.isKnownNode(candidate)).toBe(false)
  const extended = sdkSchema.extend({
    definitions: [defineNode({ kind: 'forged', data: () => true })]
  })
  expect(extended.isKnownNode(candidate)).toBe(true)
  expect(sdkSchema.isKnownNode(candidate)).toBe(false)
  expect(Object.isFrozen(definitions)).toBe(true)
  expect(Object.values(definitions).every(Object.isFrozen)).toBe(true)
})

test('the contract reader rejects unsupported constraints and invalid references before generation', () => {
  const root = schema('Example', object({ value: ref('Value') }))
  const parse = (shape: unknown) =>
    parseSchema(
      {
        ...root,
        definitions: [{ name: 'Value', shape }]
      },
      'example'
    )

  for (const unsupported of [
    { kind: 'string', pattern: 'secret' },
    {
      kind: 'nullable',
      inner: { kind: 'string' },
      values: ['restricted', null]
    },
    { kind: 'string', inner: { kind: 'boolean' } },
    { kind: 'reference', name: 'Value', value: 'ignored' },
    { kind: 'nullable', inner: { kind: 'enum', values: [null] } }
  ]) {
    expect(() => parse(unsupported)).toThrow('example.definitions')
  }

  expect(() => parseSchema(root, 'example')).toThrow('unresolved reference')
  expect(() => parse(object({ next: ref('Value') }))).toThrow(
    'recursive reference'
  )
})

test('plugin groups accept parsed definitions and reject duplicate payload names', () => {
  const plain = parseSchema(
    schema('Example', object({ value: { kind: 'string' } })),
    'example'
  )

  const entry = {
    schema: plain,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  } as const

  expect(() => goNodes(nodeModule({ 'test/example@1': entry }))).not.toThrow()

  expect(() =>
    nodeModule({
      'test/example@1': entry,
      'other/example@1': { ...entry, schema: { ...plain, name: 'ExampleData' } }
    })
  ).not.toThrow()

  expect(() =>
    nodeModule({
      'test/example@1': entry,
      'other/example@1': entry
    })
  ).toThrow(/Duplicate generated payload type/)
})
