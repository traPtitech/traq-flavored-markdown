import { expect, test } from 'bun:test'

import { object, schema } from './fixtures.ts'
import { loadValidator } from './validator.ts'

test.each(['__proto__', 'constructor', 'toString'])(
  'generated validators distinguish own and missing %s fields',
  async name => {
    const fields = { [name]: { kind: 'string' } } as const
    const required = await loadValidator(schema('Required', object(fields)))
    const optional = await loadValidator(
      schema('Optional', object(fields, [name]))
    )

    expect(required({})).toBe(false)
    expect(optional({})).toBe(true)

    for (const validate of [required, optional]) {
      expect(validate({ [name]: 'value' })).toBe(true)
      expect(validate({ [name]: false })).toBe(false)
      expect(validate(Object.create({ [name]: 'value' }))).toBe(false)
    }
  }
)
