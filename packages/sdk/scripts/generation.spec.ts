import { expect, test } from 'bun:test'

import type { RawSchema } from '../../../tools/contracts/model/schema.ts'
import { processingFiles } from './codegen/processing.ts'

test('Rust processing options and nested results generate without host changes', () => {
  const object = (
    title: string,
    properties: Record<string, RawSchema>
  ): RawSchema => ({
    title,
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
    $defs: undefined as Record<string, RawSchema> | undefined
  })

  const details = object('Details', {
    labels: { type: 'array', items: { type: 'string' } }
  })

  const options = object('ExtractorOptions', {
    compact: { type: 'boolean' },
    details: { $ref: '#/$defs/Details' }
  })

  options.$defs = { Details: details }

  const output = object('Extraction', {
    details: { $ref: '#/$defs/Details' },
    batches: { type: 'array', items: { $ref: '#/$defs/Details' } }
  })

  output.$defs = { Details: details }

  const schemas = {
    ExtractorOptions: options,
    Extraction: output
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

  output.$defs = {
    Details: object('Details', { other: { type: 'boolean' } })
  }

  expect(() => processingFiles(schemas)).toThrow(/Conflicting contract/)
})

test('Go processing emits local enum contracts when generating optional fields', () => {
  const files = processingFiles({
    ExtractorOptions: {
      title: 'ExtractorOptions',
      type: 'object',
      additionalProperties: false,
      properties: { kind: { $ref: '#/$defs/ReferenceKind', default: 'user' } },
      $defs: {
        ReferenceKind: { type: 'string', enum: ['user', 'group', 'channel'] }
      }
    }
  })

  const go = files.get('go/generated_processing.go')!
  expect(go).toContain('type ReferenceKind string')
  expect(go).toContain('Kind ReferenceKind')
  expect(go).toContain('kind,omitempty')
  expect(go).not.toContain('packages/plugins/')
})
