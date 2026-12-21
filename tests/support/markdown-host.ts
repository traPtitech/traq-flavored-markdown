import { v1 } from '@traq-flavored-markdown/profile-traq'
import { schema } from '@traq-flavored-markdown/profile-traq/nodes'
import { Grammar, type GrammarRecipe } from '@traq-flavored-markdown/sdk'
import { createRuntime as runtime } from '@traq-flavored-markdown/sdk/spi'
import {
  attachProcessing,
  processingExtension
} from '@traq-flavored-markdown/traq/processing'

export {
  analyzeMessage,
  endsWithResourceLink
} from '@traq-flavored-markdown/profile-traq/messages'
export { definitions, schema } from '@traq-flavored-markdown/profile-traq/nodes'
export { createRuntime as createBrowserRuntime } from '@traq-flavored-markdown/traq/browser'
export {
  createHtmlRenderer,
  createMessageView
} from '@traq-flavored-markdown/profile-traq/renderer'

export type {
  RenderHandlers,
  HtmlRendererOptions,
  MessageView,
  MessageViewOptions
} from '@traq-flavored-markdown/profile-traq/renderer'

const commonmarkRecipe: GrammarRecipe = {
  plugins: ['commonmark/core', 'commonmark/html'],
  before: [
    {
      phase: 'inline',
      rule: 'commonmark/html/html',
      anchor: 'commonmark/core/entity'
    },
    {
      phase: 'block',
      rule: 'commonmark/html/html',
      anchor: 'commonmark/core/heading'
    }
  ]
}

export const presets = {
  commonmark: new Grammar(commonmarkRecipe),
  traq: { v1 }
}
export const createRuntime = (bytes: Uint8Array) =>
  runtime(bytes, schema, {
    sourceText: { kind: 'commonmark.text', field: 'value' }
  })
export const createProcessingRuntime = async (bytes: Uint8Array) => {
  const base = await runtime(bytes, schema, {
    sourceText: { kind: 'commonmark.text', field: 'value' },
    extensions: [processingExtension]
  })

  return Object.freeze({ ...base, ...attachProcessing(base) })
}

export const isKnownNode = schema.isKnownNode.bind(schema)
