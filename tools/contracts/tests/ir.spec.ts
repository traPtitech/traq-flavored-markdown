import { expect, test } from 'bun:test'

import { payloadFields } from '../emitters/kotlin-payload.ts'
import { kotlinContracts } from '../emitters/kotlin.ts'
import { layout } from '../model/binary.ts'
import { contractModule, taggedVariants } from '../model/ir.ts'
import { parseOperationSchema, parseSchema } from '../model/read-schema.ts'
import { expandSchema, inspectSchema } from '../model/schema.ts'
import { object, operationSchema, ref, schema, uint } from './fixtures.ts'

test('request contracts retain omission, defaults, and named references', () => {
  const options = parseOperationSchema(
    operationSchema(
      'Options',
      {
        kind: 'object',
        fields: [
          {
            name: 'origin',
            required: false,
            default: '',
            shape: { kind: 'string' }
          },
          {
            name: 'enabled',
            required: false,
            default: false,
            shape: { kind: 'boolean' }
          },
          { name: 'count', required: false, default: 0, shape: uint() },
          {
            name: 'flag',
            required: false,
            default: null,
            shape: { kind: 'nullable', inner: { kind: 'boolean' } }
          },
          { name: 'nested', required: true, shape: ref('Nested') }
        ]
      },
      'request',
      [{ name: 'Nested', shape: object({}) }]
    ),
    '$.options'
  )

  const module = contractModule([options])
  expect(module.roots).toEqual([module.definitions.get('Options')!])
  expect(module.definitions.has('Nested')).toBe(true)

  const root = module.roots[0]!.shape
  if (root.kind !== 'object') throw Error('expected object')

  expect(root.fields.map(field => field.default)).toEqual([
    '',
    false,
    0,
    null,
    undefined
  ])
  expect(root.fields[4]).toEqual({
    name: 'nested',
    required: true,
    shape: ref('Nested')
  })
  expect(expandSchema(options)).toMatchObject({
    fields: [
      { required: false },
      { default: false },
      { default: 0 },
      { default: null },
      { shape: { kind: 'object', name: 'Nested' } }
    ]
  })
})

test('a module shares named declarations across operation signatures', () => {
  const fields = object({ value: ref('Value') })
  const definitions = [{ name: 'Value', shape: { kind: 'string' } as const }]
  const input = operationSchema('Input', fields, 'request', definitions)
  const output = operationSchema(
    'Result',
    fields,
    'response',
    structuredClone(definitions)
  )
  const contracts = contractModule([input, output])

  expect(contracts.roots.map(root => root.name)).toEqual(['Input', 'Result'])
  expect([...contracts.definitions.keys()]).toEqual([
    'Input',
    'Value',
    'Result'
  ])
  expect(() =>
    contractModule([input, schema('Value', { kind: 'boolean' })])
  ).toThrow('Conflicting contract: Value')
})

test('references are local, acyclic and reachable only through the root', () => {
  const value = schema('Root', ref('Alias'), [
    { name: 'Alias', shape: ref('Value') },
    { name: 'Value', shape: { kind: 'boolean' } },
    { name: 'Extra', shape: { kind: 'string' } }
  ])

  expect(inspectSchema(value).referenced.sort()).toEqual(['Alias', 'Value'])

  for (const invalid of [
    { ...value, shape: ref('Missing') },
    { ...value, shape: ref('Root') },
    schema('Root', ref('Alias'), [{ name: 'Alias', shape: ref('Root') }]),
    {
      ...value,
      definitions: [
        ...value.definitions,
        { name: 'Extra', shape: ref('Value') }
      ]
    },
    {
      ...value,
      definitions: [...value.definitions, { name: 'Root', shape: ref('Value') }]
    },
    {
      ...value,
      definitions: [
        ...value.definitions,
        { name: 'Unused', shape: ref('Unused') }
      ]
    },
    schema('Root', ref('Alias'), [
      { name: 'Alias', shape: ref('Value') },
      { name: 'Value', shape: ref('Alias') }
    ])
  ]) {
    expect(() => parseSchema(invalid, '$.root')).toThrow('$.root')
  }
})

test('unused aliases can refer to a definition folded into the root', () => {
  const value = schema('Root', uint('uint8'), [
    { name: 'Alias', shape: ref('Root') }
  ])

  expect(inspectSchema(parseSchema(value, '$.root'))).toEqual({
    root: uint('uint8'),
    referenced: []
  })
})

const variant = (field: string, tag: string) =>
  object({ [field]: { kind: 'literal', value: tag } })

test('unused unions can use the root as a named discriminator value', () => {
  const value = schema('Tag', { kind: 'literal', value: 'ok' }, [
    {
      name: 'Result',
      shape: {
        kind: 'union',
        discriminator: 'kind',
        variants: [object({ kind: ref('Tag') }), variant('kind', 'failure')]
      }
    }
  ])

  expect(inspectSchema(value).referenced).toEqual([])
})

test('variant and tag aliases leave named fields intact for host declarations', () => {
  const union = {
    kind: 'union' as const,
    discriminator: 'kind',
    variants: [ref('Success'), variant('kind', 'failure')]
  }
  const result = schema('Result', union, [
    { name: 'Success', shape: object({ kind: ref('Tag'), id: ref('Id') }) },
    { name: 'Tag', shape: { kind: 'literal', value: 'success' } },
    { name: 'Id', shape: uint() }
  ])
  const { definitions } = contractModule([result])

  expect(taggedVariants(union, definitions)).toEqual([
    { tag: 'success', fields: object({ id: ref('Id') }).fields },
    { tag: 'failure', fields: [] }
  ])
  expect(layout(expandSchema(result))).toEqual({
    choice: [
      { object: [['kind', { literal: 'failure' }]] },
      {
        object: [
          ['id', 'uint'],
          ['kind', { literal: 'success' }]
        ]
      }
    ]
  })
})

test('the same discriminator drives Kotlin JSON, node payloads and binary layout', () => {
  const result = schema('Result', {
    kind: 'union',
    discriminator: 'kind',
    variants: [variant('kind', 'success'), variant('kind', 'failure')]
  })
  const value = expandSchema(result)

  expect(layout(value)).toEqual({
    choice: [
      { object: [['kind', { literal: 'failure' }]] },
      { object: [['kind', { literal: 'success' }]] }
    ]
  })
  expect(payloadFields(value, 'Result')).toContain('discriminator = "kind"')
  expect(kotlinContracts('test', [result])).toContain(
    'JsonClassDiscriminator("kind")'
  )
})

test('union tags must be required, unambiguous and distinct', () => {
  const first = variant('kind', 'first')

  for (const invalid of [
    first,
    variant('type', 'second'),
    object({ kind: { kind: 'literal', value: 'second' } }, ['kind']),
    object({
      kind: { kind: 'literal', value: 'second' },
      other: { kind: 'literal', value: 'x' }
    })
  ]) {
    expect(() =>
      parseSchema(
        schema('Result', {
          kind: 'union',
          discriminator: 'kind',
          variants: [first, invalid]
        }),
        '$.result'
      )
    ).toThrow('discriminator')
  }
})
