import { expect, test } from 'bun:test'

import { goContracts } from '../emitters/go/declarations.ts'
import { contractModule } from '../model/module.ts'
import { parseSchema } from '../model/read-schema.ts'
import { object, schema, uint } from './fixtures.ts'
import { loadValidator } from './validator.ts'

const integerFormats = [
  ['uint8', 255],
  ['uint16', 65535],
  ['uint32', 0xffffffff]
] as const

test('resolved integer contracts require bounds within the declared format', () => {
  for (const [format, maximum] of integerFormats) {
    const count = schema('Count', uint(format))
    expect(parseSchema(count, 'count').shape).toEqual({
      kind: 'integer',
      format,
      min: 0,
      max: maximum
    })

    for (const shape of [
      { kind: 'integer', format, min: 0 },
      uint(format, -1),
      uint(format, 0, maximum + 1),
      uint(format, 1, 0),
      uint(format, 0, 0.5),
      { ...uint(format), multipleOf: 2 }
    ]) {
      expect(() => parseSchema({ ...count, shape }, 'count')).toThrow()
    }
  }
})

test('generated numeric payload validators retain Rust integer bounds', async () => {
  for (const [format, maximum] of integerFormats) {
    const numeric = schema('Numeric', object({ value: uint(format) }))
    const bounded = schema('Bounded', object({ value: uint(format, 0, 6) }))

    const validate = await loadValidator(numeric)

    for (const value of [0, 1, maximum]) {
      expect(validate({ value })).toBe(true)
    }

    for (const value of [-1, maximum + 1, 0.5, null, '1', NaN, Infinity]) {
      expect(validate({ value })).toBe(false)
    }

    expect(validate({})).toBe(false)
    expect(validate({ value: 1, extra: 1 })).toBe(false)

    expect(goContracts('example', contractModule([numeric]))).toMatch(
      new RegExp('Value ' + format)
    )

    const validateBounded = await loadValidator(bounded)
    expect(validateBounded({ value: 6 })).toBe(true)
    expect(validateBounded({ value: 7 })).toBe(false)
  }
})

test('generated payload validators check array items', async () => {
  const effects = schema(
    'EffectsData',
    object({
      animations: {
        kind: 'array',
        items: { kind: 'enum', values: ['rotate', 'rotate-inv'] }
      }
    })
  )

  const validate = await loadValidator(effects)
  expect(validate({ animations: [] })).toBe(true)
  expect(validate({ animations: ['rotate', 'rotate-inv'] })).toBe(true)
  expect(validate({ animations: ['unexpected'] })).toBe(false)
  expect(validate({ animations: [null] })).toBe(false)
  expect(validate({ animations: null })).toBe(false)
})
