import { definitions } from '@traq-flavored-markdown/plugin-extensions/nodes'
import { expect, test } from 'bun:test'

test('table alignments must be explicit data even for nullable elements', () => {
  const accepts = (alignments: unknown[]) =>
    definitions.Table.validateData({ alignments })
  expect(accepts([null])).toBe(true)
  expect(accepts(['left', null])).toBe(true)
  expect(accepts([])).toBe(false)
  expect(accepts([undefined])).toBe(false)
  expect(accepts(new Array(1))).toBe(false)

  const inherited = new Array(1)
  Object.setPrototypeOf(inherited, [null])
  expect(accepts(inherited)).toBe(false)

  const accessor = Object.defineProperty([], 0, {
    get() {
      throw new Error('Unexpected getter call')
    }
  })

  expect(accepts(accessor)).toBe(false)
})
