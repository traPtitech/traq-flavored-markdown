import { expect, test } from 'bun:test'

import { goContracts } from '../emitters/go/declarations.ts'
import { typescriptContracts } from '../emitters/typescript/declarations.ts'
import { contractModule } from '../model/module.ts'
import { object, operationSchema, ref, schema } from './fixtures.ts'

test('Rust processing options and nested results generate without host changes', () => {
  const details = {
    name: 'Details',
    shape: object({ labels: { kind: 'array', items: { kind: 'string' } } })
  }

  const schemas = {
    ExtractorOptions: operationSchema(
      'ExtractorOptions',
      object({ compact: { kind: 'boolean' }, details: ref('Details') }),
      'request',
      [details]
    ),
    Extraction: operationSchema(
      'Extraction',
      object({
        details: ref('Details'),
        batches: { kind: 'array', items: ref('Details') }
      }),
      'response',
      [details]
    )
  }

  const module = contractModule(Object.values(schemas))
  const go = goContracts('example', module)
  expect(go).toMatch(/Compact bool/)
  expect(go).toMatch(/Batches \[\]Details/)
  expect(go).toMatch(/Labels \[\]string/)
  expect(go).toContain('func (value *Extraction) UnmarshalJSON')
  expect(go.match(/type Details struct/g)).toHaveLength(1)
  const ts = typescriptContracts(module)
  expect(ts).toMatch(/"compact": boolean/)
  expect(ts).toMatch(/"batches": Array<Details>/)
  expect(ts.match(/export type Details/g)).toHaveLength(1)

  schemas.Extraction.definitions = [
    { name: 'Details', shape: object({ other: { kind: 'boolean' } }) }
  ]

  expect(() => contractModule(Object.values(schemas))).toThrow(
    /Conflicting contract/
  )
})

test('Go external types are scoped to the package that supplies them', () => {
  const module = contractModule([
    operationSchema(
      'Diagnostic',
      object({ phase: ref('ParsePhase') }),
      'response',
      [{ name: 'ParsePhase', shape: { kind: 'enum', values: ['inline'] } }]
    )
  ])

  const sdk = goContracts('markdown', module, {
    externalTypes: ['ParsePhase']
  })
  expect(sdk).toContain('Phase ParsePhase')
  expect(sdk).not.toContain('type ParsePhase string')
  expect(goContracts('example', module)).toContain('type ParsePhase string')
  expect(typescriptContracts(module)).toContain('export type ParsePhase =')
})

test('private Go decoders expose one set of constants with the host enum type', () => {
  const module = contractModule([
    schema('ErrorCode', { kind: 'enum', values: ['invalid_utf8'] })
  ])
  const options = { privateTypes: true, publicEnumConstants: ['ErrorCode'] }
  const source = goContracts('example', module, options)

  expect(source).toContain('type errorCode string')
  expect(source).toContain('ErrorCodeInvalidUTF8 ErrorCode = "invalid_utf8"')
  expect(source).not.toContain('errorCodeInvalidUTF8')
  expect(source).toContain('func (value *errorCode) UnmarshalJSON')

  expect(() =>
    goContracts('example', module, {
      ...options,
      reservedNames: ['ErrorCodeInvalidUTF8']
    })
  ).toThrow('Conflicting Go identifier ErrorCodeInvalidUTF8')

  for (const definitions of [[], [schema('ErrorCode', { kind: 'string' })]]) {
    expect(() =>
      goContracts('example', contractModule(definitions), options)
    ).toThrow('Expected a local Go enum: ErrorCode')
  }
})

test('Go declaration checks use the final wire names', () => {
  const module = contractModule([
    schema('Options', object({})),
    schema('WireOptions', object({}))
  ])
  expect(() =>
    goContracts('example', module, {
      wireTypes: ['Options'],
      privateTypes: true
    })
  ).toThrow('Conflicting Go identifier wireOptions')
})

test('Go processing emits local enum contracts when generating optional fields', () => {
  const module = contractModule([
    operationSchema(
      'ExtractorOptions',
      {
        kind: 'object',
        fields: [
          {
            name: 'kind',
            shape: ref('ReferenceKind'),
            required: false,
            default: 'user'
          }
        ]
      },
      'request',
      [
        {
          name: 'ReferenceKind',
          shape: { kind: 'enum', values: ['user', 'group', 'channel'] }
        }
      ]
    )
  ])

  const go = goContracts('example', module)
  expect(go).toContain('type ReferenceKind string')
  expect(go).toContain('Kind ReferenceKind')
  expect(go).toContain('kind,omitempty')
  expect(go).not.toContain('packages/plugins/')
})

test('request and response uses share one generated declaration', () => {
  const module = contractModule([
    operationSchema('Message', object({ text: { kind: 'string' } }), [
      'request',
      'response'
    ])
  ])

  const go = goContracts('example', module)
  const ts = typescriptContracts(module)
  expect(go.match(/type Message struct/g)).toHaveLength(1)
  expect(ts.match(/export type Message =/g)).toHaveLength(1)
  expect(ts.match(/export const isMessage =/g)).toHaveLength(1)
})
