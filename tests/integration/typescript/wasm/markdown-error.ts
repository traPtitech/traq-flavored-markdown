import { MarkdownError } from '@traq-flavored-markdown/sdk'
import { expect } from 'bun:test'

export function thrown(run: () => unknown): MarkdownError {
  try {
    run()
  } catch (error) {
    if (error instanceof MarkdownError) return error
    throw error
  }

  throw new Error('Expected MarkdownError')
}

export function expectCode(run: () => unknown, code: MarkdownError['code']) {
  expect(thrown(run).code).toBe(code)
}
