import { expect, test } from 'bun:test'

import cases from './cases.json' with { type: 'json' }
import {
  parseComparisonPlan,
  parseDifferenceRow,
  parseSource,
  parseWorkerResults,
  protocolSchemas
} from './comparison.ts'
import { protocolJSON } from './generate.ts'

const decoders = {
  source: parseSource,
  difference: (json: string) => parseDifferenceRow(JSON.parse(json)),
  plan: (json: string) => parseComparisonPlan(JSON.parse(json)),
  results: (json: string) => parseWorkerResults(JSON.parse(json))
} satisfies Record<keyof typeof protocolSchemas, (json: string) => unknown>

function decoderFor(schema: string) {
  if (!Object.hasOwn(decoders, schema)) {
    throw new Error('Unknown fixture schema: ' + schema)
  }

  return decoders[schema as keyof typeof decoders]
}

test('every shared protocol schema has positive and negative cases', () => {
  for (const schema of Object.keys(protocolSchemas)) {
    const outcomes = cases
      .filter(item => item.schema === schema)
      .map(item => item.valid)

    expect(new Set(outcomes), schema).toEqual(new Set([true, false]))
  }
})

for (const [index, item] of cases.entries()) {
  test(`shared protocol case ${index + 1}: ${item.schema} (valid=${item.valid})`, () => {
    const decode = decoderFor(item.schema)
    expect(typeof item.valid).toBe('boolean')
    expect(typeof item.json).toBe('string')

    if (item.valid) {
      expect(() => decode(item.json)).not.toThrow()
    } else {
      expect(() => decode(item.json)).toThrow()
    }
  })
}

test('the embedded Go schema is exactly the TypeScript protocol description', async () => {
  expect(
    await Bun.file(
      new URL('../comparison/go/protocol_schema.json', import.meta.url)
    ).json()
  ).toEqual(JSON.parse(protocolJSON()))
})
