import { v1 } from '@traq-flavored-markdown/profile-traq'
import { names } from '@traq-flavored-markdown/profile-traq/nodes'
import { createRuntime } from '@traq-flavored-markdown/traq/browser'
import { expect, test } from 'bun:test'

test('browser runtime loads the packaged Wasm once', async () => {
  const originalFetch = globalThis.fetch

  globalThis.fetch = Object.assign(
    () => Promise.resolve(new Response(null, { status: 503 })),
    { preconnect: originalFetch.preconnect }
  )

  try {
    await expect(createRuntime()).rejects.toMatchObject({
      code: 'transport_error',
      operation: 'load'
    })
  } finally {
    globalThis.fetch = originalFetch
  }

  const [first, second] = await Promise.all([createRuntime(), createRuntime()])
  expect(first).not.toBe(second)
  const parser = first.createParser(v1)
  first.dispose()
  expect(() => parser.parse('x')).toThrow(/disposed/)
  const live = second.createParser(v1)
  expect(live.parseInline('**x**').children[0]!.kind).toBe(names.Strong)
  second.dispose()
})
