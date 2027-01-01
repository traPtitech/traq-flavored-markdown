import { expect, test } from 'bun:test'

import { kotlinContracts } from '../emitters/kotlin/contracts.ts'
import { contractModule } from '../model/module.ts'
import { object, ref, schema, uint } from './fixtures.ts'
import { loadValidator } from './validator.ts'

test('tagged Rust unions validate their discriminators and variant fields', async () => {
  const stamp = schema(
    'StampData',
    object({
      kind: ref('StampKind'),
      animations: {
        kind: 'array',
        items: { kind: 'enum', values: ['rotate', 'rotate-inv'] }
      }
    }),
    [
      {
        name: 'StampKind',
        shape: {
          kind: 'union',
          discriminator: 'type',
          variants: [
            ref('NormalStamp'),
            object({
              type: { kind: 'literal', value: 'hex_color' },
              name: { kind: 'string' },
              rgb: uint()
            })
          ]
        }
      },
      {
        name: 'NormalStamp',
        shape: object({ type: ref('NormalTag'), name: { kind: 'string' } })
      },
      { name: 'NormalTag', shape: { kind: 'literal', value: 'normal' } }
    ]
  )

  const validate = await loadValidator(stamp)
  let reads = 0

  const accessor = {
    get type() {
      reads++
      return 'normal'
    },
    name: 'x'
  }

  expect(validate({ kind: accessor, animations: [] })).toBe(false)
  expect(reads).toBe(0)
  expect(
    validate({ kind: { type: '__proto__', name: 'x' }, animations: [] })
  ).toBe(false)

  expect(
    validate({ kind: { type: 'normal', name: 'x' }, animations: [] })
  ).toBe(true)

  expect(
    validate({
      kind: { type: 'hex_color', name: 'x', rgb: 0 },
      animations: ['rotate']
    })
  ).toBe(true)

  for (const kind of [
    { type: 'invalid', name: 'x' },
    { type: 'normal' },
    { type: 'normal', name: 'x', rgb: 0 },
    { type: 'hex_color', name: 'x', rgb: -1 }
  ]) {
    expect(validate({ kind, animations: [] })).toBe(false)
  }

  expect(
    validate({ kind: { type: 'normal', name: 'x' }, animations: ['bad'] })
  ).toBe(false)
})

test('Kotlin sealed interfaces expose required fields common to every variant', () => {
  const source = kotlinContracts(
    'sdk',
    contractModule([
      schema('Marker', {
        kind: 'union',
        discriminator: 'kind',
        variants: [
          object({
            kind: { kind: 'literal', value: 'open' },
            start: uint(),
            value: uint()
          }),
          object({
            kind: { kind: 'literal', value: 'prefix' },
            start: uint(),
            value: { kind: 'string' },
            columns: uint()
          })
        ]
      })
    ])
  )

  expect(source).toContain('sealed interface Marker {\n    val start: Long')
  expect(source.match(/override val start: Long/g)).toHaveLength(2)
  expect(source).not.toContain('override val value')
  expect(source).not.toContain('override val columns')
})
