import { expect, test } from 'bun:test'

import { contractModule } from '../model/module.ts'
import { parseSchema } from '../model/read-schema.ts'
import { expandSchema } from '../model/schema.ts'
import { object, schema } from './fixtures.ts'
import { loadValidator } from './validator.ts'

test('resolved string contracts preserve bounds and reject malformed constraints', () => {
  const bounded = { kind: 'string', minLength: 2, maxLength: 2 } as const
  const label = schema('Label', object({ value: bounded }))
  const module = contractModule([parseSchema(label, 'label')])

  expect(module.definitions.get('Label')?.shape).toMatchObject({
    kind: 'object',
    fields: [{ shape: { kind: 'string', minLength: 2, maxLength: 2 } }]
  })

  const nullable = schema('NullableLabel', { kind: 'nullable', inner: bounded })
  expect(expandSchema(parseSchema(nullable, 'nullableLabel'))).toMatchObject({
    kind: 'nullable',
    inner: { kind: 'string', minLength: 2, maxLength: 2 }
  })

  const text = schema('Text', bounded)
  const parse = (shape: unknown) => parseSchema({ ...text, shape }, 'text')

  for (const bound of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '2']) {
    expect(() => parse({ kind: 'string', minLength: bound })).toThrow()
    expect(() => parse({ kind: 'string', maxLength: bound })).toThrow()
  }

  expect(() => parse({ ...bounded, minLength: 3 })).toThrow()
  expect(() => parse({ ...bounded, pattern: '[a-z]+' })).toThrow()
})

test('generated string validators count Unicode scalars rather than bytes, UTF-16 units or graphemes', async () => {
  const text = schema(
    'Text',
    object({
      value: { kind: 'string', minLength: 2, maxLength: 2 },
      lower: { kind: 'string', minLength: 2 },
      upper: { kind: 'string', maxLength: 2 },
      empty: { kind: 'string', maxLength: 0 }
    })
  )

  const validate = await loadValidator(text)
  const fields = { lower: '日😀字', upper: '', empty: '' }

  for (const value of ['ab', '日😀', 'e\u0301']) {
    expect(validate({ ...fields, value })).toBe(true)
  }

  for (const value of [
    '',
    '日',
    '😀',
    'abc',
    '日😀字',
    '\ud800x',
    'x\udc00',
    null,
    2
  ]) {
    expect(validate({ ...fields, value })).toBe(false)
  }

  expect(validate({ ...fields, value: '日😀', lower: '😀' })).toBe(false)
  expect(validate({ ...fields, value: '日😀', upper: '日😀字' })).toBe(false)
  expect(validate({ ...fields, value: '日😀', empty: '😀' })).toBe(false)
})
