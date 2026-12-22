import { createHighlighter } from '@traq-flavored-markdown/plugin-commonmark/highlight'
import { createMathRenderer } from '@traq-flavored-markdown/plugin-extensions/math'
import { createPresentationAdapters } from '@traq-flavored-markdown/profile-traq/adapters'

export * from './markdown-host.ts'

export const withDefaultAdapters = createPresentationAdapters({
  createHighlighter,
  createMathRenderer,
  mathOutput: 'html'
})
export { createHighlighter, createMathRenderer }
