import { expect, test } from 'bun:test'

import {
  object,
  operationSchema,
  ref
} from '../../../tools/contracts/tests/fixtures.ts'
import { processingFiles } from './codegen/processing.ts'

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

  const files = processingFiles(schemas)
  const go = files.get('go/generated_processing.go')
  expect(go).toMatch(/Compact bool/)
  expect(go).toMatch(/Batches \[\]Details/)
  expect(go).toMatch(/Labels \[\]string/)
  expect(go).toContain('func (value *Extraction) UnmarshalJSON')
  expect(go!.match(/type Details struct/g)).toHaveLength(1)
  const ts = files.get('typescript/src/generated/processing.ts')
  expect(ts).toMatch(/"compact": boolean/)
  expect(ts).toMatch(/"batches": Array<Details>/)
  expect(ts!.match(/export type Details/g)).toHaveLength(1)

  expect(() => processingFiles(schemas, { goRoots: ['Missing'] })).toThrow(
    'Missing Go contract: Missing'
  )

  schemas.Extraction.definitions = [
    { name: 'Details', shape: object({ other: { kind: 'boolean' } }) }
  ]

  expect(() => processingFiles(schemas)).toThrow(/Conflicting contract/)
})

test('Go processing emits local enum contracts when generating optional fields', () => {
  const files = processingFiles({
    ExtractorOptions: operationSchema(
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
  })

  const go = files.get('go/generated_processing.go')!
  expect(go).toContain('type ReferenceKind string')
  expect(go).toContain('Kind ReferenceKind')
  expect(go).toContain('kind,omitempty')
  expect(go).not.toContain('packages/plugins/')
})

test('request and response uses share one generated declaration', () => {
  const files = processingFiles({
    Message: operationSchema('Message', object({ text: { kind: 'string' } }), [
      'request',
      'response'
    ])
  })

  const go = files.get('go/generated_processing.go')!
  const ts = files.get('typescript/src/generated/processing.ts')!
  expect(go.match(/type Message struct/g)).toHaveLength(1)
  expect(ts.match(/export type Message =/g)).toHaveLength(1)
  expect(ts.match(/export const isMessage =/g)).toHaveLength(1)
})
