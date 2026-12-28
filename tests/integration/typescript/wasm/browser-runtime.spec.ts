import { v1 } from '@traq-flavored-markdown/profile-traq'
import { names, schema } from '@traq-flavored-markdown/profile-traq/nodes'
import { createRuntime as createGenericRuntime } from '@traq-flavored-markdown/sdk/spi'
import { ast, createRuntime } from '@traq-flavored-markdown/traq/browser'
import { expect, test } from 'bun:test'

import { wasmBytes, wasmMetadata } from './artifact.ts'

test('browser runtime retries failed loads and only caches compatible Wasm', async () => {
  const originalFetch = globalThis.fetch
  let response = new Response(null, { status: 503 })

  globalThis.fetch = Object.assign(() => Promise.resolve(response), {
    preconnect: originalFetch.preconnect
  })

  try {
    await expect(createRuntime()).rejects.toMatchObject({
      code: 'transport_error',
      operation: 'load'
    })

    const stale = Buffer.from(wasmBytes)
    const index = stale.indexOf(wasmMetadata.contractId)
    expect(index).toBeGreaterThanOrEqual(0)
    stale.fill(48, index, index + wasmMetadata.contractId.length)

    using custom = await createGenericRuntime(stale, schema)
    expect(custom).not.toHaveProperty('checkOpen')
    expect(custom).not.toHaveProperty('snapshotConfiguration')
    expect(custom.capabilities.catalog.plugins.length).toBeGreaterThan(0)

    response = new Response(stale)
    await expect(createRuntime()).rejects.toMatchObject({
      code: 'contract_mismatch'
    })
  } finally {
    globalThis.fetch = originalFetch
  }

  const [first, second] = await Promise.all([createRuntime(), createRuntime()])
  expect(first).not.toHaveProperty('openExtension')
  expect(first).not.toHaveProperty('schema')
  expect(first).not.toBe(second)
  const parser = first.compile(v1).withOutput(ast)
  first.dispose()
  expect(() => parser.parse('x')).toThrow(/disposed/)
  const live = second.compile(v1).withOutput(ast)
  expect(live.parseInline('**x**').children[0]!.kind).toBe(names.Strong)
  second.dispose()
})
