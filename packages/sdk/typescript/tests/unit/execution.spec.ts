import { createDocumentSchema } from '@traq-flavored-markdown/core'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

import {
  ExecutionScope,
  parserHandle,
  processorHandle
} from '../../src/runtime/execution.js'

const opaqueSchema = createDocumentSchema().withUnknownNodes()

function expectDisposed(operation: string, call: () => unknown) {
  expect(call).toThrow(expect.objectContaining({ code: 'disposed', operation }))
}

test('disposal detaches the parser before a reentrant or failing release', () => {
  let releases = 0
  const failure = new Error('drop failed')
  const parser = parserHandle(
    new ExecutionScope(),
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
  const document = createDocument({
    input: { source: '', children: [] },
    schema: opaqueSchema
  })
  let releases = 0
  let completed = false
  const processor = processorHandle(
    new ExecutionScope(),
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

test('closing an owner detaches plans without dropping individual native resources', () => {
  const owner = new ExecutionScope()
  let releases = 0
  const release = () => {
    releases++
  }

  const first = parserHandle(owner, source => source, release)
  const second = parserHandle(owner, source => source, release)
  first.dispose()
  expect(second.parse('open')).toBe('open')

  owner.dispose()
  expectDisposed('parse', () => second.parse('closed'))
  expectDisposed('parseInline', () => second.parseInline('closed'))
  expectDisposed('withOutput', () => parserHandle(owner, source => source))
  second.dispose()
  expect(releases).toBe(1)
})
