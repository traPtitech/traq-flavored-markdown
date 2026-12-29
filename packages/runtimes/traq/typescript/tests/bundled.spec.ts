import { MarkdownError } from '@traq-flavored-markdown/sdk'
import { expect, test } from 'bun:test'

import { runtimeFactory } from '../src/bundled.js'

test('bundled runtimes share a pending load and retry after a transport failure', async () => {
  const cause = new Error('unavailable')
  let attempts = 0
  const create = runtimeFactory(async () => {
    attempts++
    throw cause
  })

  const results = await Promise.allSettled([create(), create()])
  expect(attempts).toBe(1)

  for (const result of results) {
    if (result.status !== 'rejected') throw new Error('Expected a load failure')
    expect(result.reason).toBeInstanceOf(MarkdownError)
    expect(result.reason).toMatchObject({
      code: 'transport_error',
      operation: 'load',
      cause
    })
  }

  await expect(create()).rejects.toMatchObject({ operation: 'load' })
  expect(attempts).toBe(2)
})

test('invalid Wasm is reported separately from a failed load', async () => {
  const create = runtimeFactory(async () => new Uint8Array([0]))
  await expect(create()).rejects.toMatchObject({
    code: 'transport_error',
    operation: 'compileRuntime',
    cause: expect.any(WebAssembly.CompileError)
  })
})
