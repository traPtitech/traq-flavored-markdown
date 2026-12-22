import { v1 } from '@traq-flavored-markdown/profile-traq'
import { schema } from '@traq-flavored-markdown/profile-traq/nodes'
import { Grammar } from '@traq-flavored-markdown/sdk'
import { createRuntime as runtime } from '@traq-flavored-markdown/sdk/spi'
import {
  attachProcessing,
  processingExtension
} from '@traq-flavored-markdown/traq/processing'

export {
  analyzeMessage,
  endsWithStandaloneLink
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

export const presets = {
  commonmark: Grammar.of(
    'commonmark',
    { plugin: 'commonmark/core' },
    { plugin: 'commonmark/html' }
  ),
  traq: { v1 }
}
export const createRuntime = (bytes: Uint8Array) => runtime(bytes, schema)
export const createProcessingRuntime = async (bytes: Uint8Array) => {
  const base = await runtime(bytes, schema, {
    extensions: [processingExtension]
  })

  return Object.freeze({
    ...base,
    get capabilities() {
      return base.capabilities
    },
    ...attachProcessing(base)
  })
}

export const isKnownNode = schema.isKnownNode.bind(schema)
