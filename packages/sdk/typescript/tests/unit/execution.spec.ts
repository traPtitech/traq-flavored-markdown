import { Document } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

import { parserHandle, processorHandle } from '../../src/runtime/execution.js'

function expectDisposed(operation: string, call: () => unknown) {
  expect(call).toThrow(expect.objectContaining({ code: 'disposed', operation }))
}

test('disposal detaches the parser before a reentrant or failing release', () => {
  let releases = 0
  const failure = new Error('drop failed')
  const parser = parserHandle(
    source => source,
    () => {
      releases++
      parser.dispose()
      expectDisposed('parseInline', () => parser.parseInline('late'))
      throw failure
    }
  )

  expect(() => parser[Symbol.dispose]()).toThrow(failure)
  parser.dispose()
  expect(releases).toBe(1)
  expectDisposed('parse', () => parser.parse('late'))
})

test('closing a processor during validation stops further host work', () => {
  const document = new Document({ source: '', children: [] })
  let releases = 0
  let completed = false
  const processor = processorHandle(
    (_, checkOpen) => {
      processor.dispose()
      checkOpen()
      completed = true
    },
    () => {
      releases++
    }
  )

  expectDisposed('process', () => processor.process(document))
  processor[Symbol.dispose]()
  expectDisposed('process', () => processor.process(document))
  expect(releases).toBe(1)
  expect(completed).toBe(false)
})
