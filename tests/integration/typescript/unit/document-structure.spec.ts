import { createDocument } from '@traq-flavored-markdown/core/spi'
import type { DocumentTree } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

import fixtures from '../../../fixtures/document-structure.json' with { type: 'json' }
import { schema } from '../../../support/traq-markdown.ts'

test('SDK document validation follows the shared cross-language structure contract', () => {
  for (const fixture of fixtures) {
    const validate = () =>
      createDocument({
        input: fixture.document as DocumentTree,
        schema: schema.withUnknownNodes()
      })

    if (fixture.valid) {
      expect(validate, fixture.name).not.toThrow()
    } else {
      expect(validate, fixture.name).toThrow()
    }
  }
})

test('generated stamp contracts distinguish tags, enum items and dynamic text', () => {
  const build = (payloadBytes: number, name: string) =>
    createDocument({
      schema,
      limits: { sourceBytes: 0, nodes: 1, depth: 1, payloadBytes },
      input: {
        source: '',
        children: [
          {
            kind: 'traq.stamp',
            span: { start: 0, end: 0 },
            data: {
              effects: { animations: ['rotate', 'party'], size: 'large' },
              kind: { type: 'normal', name },
              literal: '!'
            }
          }
        ]
      }
    })

  expect(build(6, '猫').nodeCount).toBe(1)
  expect(() => build(5, '猫')).toThrow(
    expect.objectContaining({ resource: 'payload_bytes' })
  )
  expect(() => build(6, 'normal')).toThrow(
    expect.objectContaining({ resource: 'payload_bytes' })
  )
})
