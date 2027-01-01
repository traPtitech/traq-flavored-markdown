import { expect, test } from 'bun:test'

import { kotlinContracts, kotlinNodes } from '../emitters/kotlin/contracts.ts'
import { layout } from '../model/binary.ts'
import type { ContractShape } from '../model/ir.ts'
import { contractModule } from '../model/module.ts'
import { nodeModule } from '../model/nodes.ts'
import { parseOperationSchema, parseSchema } from '../model/read-schema.ts'
import { expandSchema, inspectSchema } from '../model/schema.ts'
import { object, operationSchema, ref, schema, uint } from './fixtures.ts'

test('contract fields require a name before any language is selected', () => {
  const empty = schema('Options', object({ '': { kind: 'string' } }))
  expect(() => parseSchema(empty, '$')).toThrow('$.shape.fields[0].name')
})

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
      { presence: { kind: 'defaulted', value: '' } },
      { presence: { kind: 'defaulted', value: false } },
      { presence: { kind: 'defaulted', value: 0 } },
      { presence: { kind: 'defaulted', value: null } },
      { shape: { kind: 'object', name: 'Nested' } }
    ]
  })
})

test('fields resolve omission independently of nullability and descriptive defaults', () => {
  const fields = [
    { name: 'required', required: true, default: 1, shape: ref('Score') },
    { name: 'optional', required: false, shape: ref('Score') },
    { name: 'fallback', required: false, default: 0, shape: ref('Score') },
    { name: 'empty', required: false, default: null, shape: ref('Score') }
  ]

  const module = contractModule([
    schema('Options', { kind: 'object', fields }, [
      { name: 'Score', shape: { kind: 'nullable', inner: ref('Bounded') } },
      { name: 'Bounded', shape: uint('uint8', 0, 6) }
    ])
  ])

  const resolved = fields.map(module.field)
  expect(resolved.map(field => field.presence)).toEqual([
    { kind: 'required' },
    { kind: 'optional' },
    { kind: 'defaulted', value: 0 },
    { kind: 'defaulted', value: null }
  ])

  for (const field of resolved) {
    expect(field.shape).toMatchObject({
      kind: 'nullable',
      inner: { kind: 'integer', max: 6 }
    })
  }
})

function withDefault(shape: ContractShape, value: unknown) {
  return schema('Options', {
    kind: 'object',
    fields: [{ name: 'choice', required: false, shape, default: value }]
  })
}

test('defaults respect scalar constraints before emission', () => {
  const cases: [ContractShape, unknown, unknown[]][] = [
    [{ kind: 'boolean' }, false, [0, 'false', null, undefined]],
    [uint('uint8', 1, 10), 1, [0, 11, 1.5, NaN]],
    [{ kind: 'number', min: -1, max: 1 }, 0.5, [-2, 2, Infinity, NaN]],
    [
      { kind: 'string', minLength: 1, maxLength: 1 },
      '猫',
      ['', 'ab', '\ud800']
    ],
    [{ kind: 'enum', values: ['a', 'b'] }, 'a', ['unknown', false]],
    [{ kind: 'literal', value: 'x' }, 'x', ['y']],
    [{ kind: 'nullable', inner: uint() }, null, ['0', -1]]
  ]

  for (const [shape, valid, rejected] of cases) {
    expect(() =>
      parseSchema(withDefault(shape, valid), '$.options')
    ).not.toThrow()

    for (const value of rejected) {
      expect(() => parseSchema(withDefault(shape, value), '$.options')).toThrow(
        'choice.default'
      )
    }
  }
})

test('collection defaults follow aliases, tagged variants and nested field requirements', () => {
  const items: ContractShape = {
    kind: 'array',
    minItems: 1,
    maxItems: 1,
    items: ref('Alias')
  }
  const options = (value: unknown) => ({
    ...withDefault(items, value),
    definitions: [
      { name: 'Alias', shape: ref('Action') },
      {
        name: 'Action',
        shape: {
          kind: 'union',
          discriminator: 'op',
          variants: [
            object({ op: { kind: 'literal', value: 'skip' } }),
            object(
              {
                op: { kind: 'literal', value: 'write' },
                text: { kind: 'string', maxLength: 1 },
                active: { kind: 'boolean' }
              },
              ['active']
            )
          ]
        } satisfies ContractShape
      }
    ]
  })
  const skip = { op: 'skip' }
  const write = { op: 'write', text: '😀' }

  expect(() => parseSchema(options([write]), '$.options')).not.toThrow()

  for (const value of [
    null,
    [],
    [skip, skip],
    [{}],
    [{ op: 'read' }],
    [{ op: 'write' }],
    [{ ...skip, extra: 1 }]
  ]) {
    expect(() => contractModule([options(value)])).toThrow('choice.default')
  }

  expect(() => contractModule([options([{ ...write, text: 'é' }])])).toThrow(
    'choice.default[0].text'
  )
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
  const contracts = contractModule([input, structuredClone(input), output])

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

test('emission order follows nested dependencies without changing declaration order', () => {
  const item = schema(
    'Item',
    object({
      values: {
        kind: 'array',
        items: { kind: 'nullable', inner: ref('Alias') }
      },
      direct: ref('Value')
    }),
    [
      { name: 'Unused', shape: ref('Item') },
      { name: 'Alias', shape: ref('Value') },
      { name: 'Value', shape: uint('uint8') }
    ]
  )
  const module = contractModule([
    item,
    schema('Other', ref('Value'), [item.definitions[2]!])
  ])

  expect([...module.definitions.keys()]).toEqual([
    'Item',
    'Unused',
    'Alias',
    'Value',
    'Other'
  ])
  expect(module.dependencyOrder.map(def => def.name)).toEqual([
    'Value',
    'Alias',
    'Item',
    'Unused',
    'Other'
  ])
  expect(inspectSchema(item).referenced).toEqual(['Value', 'Alias'])
  expect(module.expanded('Other')).toEqual({ ...uint('uint8'), name: 'Value' })
  expect(module.expanded('Item')).toEqual(expandSchema(item))
  const target = module.resolveType(ref('Alias'))
  expect(target).toEqual({ name: 'Value', shape: uint('uint8') })
  expect(module.resolveType(ref('Other'))).toBe(target)
  expect(module.resolveType(uint('uint8'))).toEqual({ shape: uint('uint8') })
  expect(() => module.resolveType(ref('Missing'))).toThrow('Missing')
})

test('invalid helper graphs fail before any declaration is emitted', () => {
  for (const target of ['Missing', 'Loop']) {
    const input = schema('Item', object({}), [
      { name: 'Loop', shape: { kind: 'array', items: ref(target) } }
    ])
    expect(() => contractModule([input])).toThrow(
      target === 'Loop'
        ? 'recursive reference to Loop'
        : 'unresolved reference to Missing'
    )
  }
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
  const module = contractModule([result])

  expect(module.variants(union)).toEqual([
    {
      tag: 'success',
      shape: ref('Success'),
      fields: object({ id: ref('Id') }).fields
    },
    { tag: 'failure', shape: variant('kind', 'failure'), fields: [] }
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

test('child arity must reference a required array after alias resolution', () => {
  const row = (items: ContractShape, arityField = 'when') =>
    nodeModule({
      row: {
        schema: schema('Row', ref('RowAlias'), [
          { name: 'RowAlias', shape: ref('RowData') },
          { name: 'RowData', shape: object({ when: ref('Items') }) },
          { name: 'Items', shape: items }
        ]),
        structure: {
          role: 'block',
          children: { kind: 'sequence', prefix: [], rest: 'item', arityField }
        }
      }
    })

  const list = { kind: 'array', items: { kind: 'string' } } as const
  const module = row(list)
  expect(module.nodes[0]).toMatchObject({
    kind: 'row',
    name: 'Row',
    payloadName: 'RowData',
    arityField: 'when'
  })

  expect(kotlinNodes('example', module)).toContain('arity = { it.`when`.size }')

  expect(() => row(list, 'missing')).toThrow(
    'Expected array for child arity: Row.missing'
  )

  expect(() => row({ kind: 'string' })).toThrow(
    'Expected array for child arity: Row.when'
  )

  expect(() => row({ kind: 'nullable', inner: list })).toThrow(
    'Expected array for child arity: Row.when'
  )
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
  const nodes = nodeModule({
    response: {
      schema: schema('Response', object({ result: ref('Result') }), [result]),
      structure: { role: 'inline', children: { kind: 'leaf' } }
    }
  })

  expect(kotlinNodes('example', nodes)).toContain('discriminator = "kind"')
  expect(kotlinContracts('test', contractModule([result]))).toContain(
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
