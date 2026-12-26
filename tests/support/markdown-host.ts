import { schema } from '@traq-flavored-markdown/profile-traq/nodes'
import { createRuntime as runtime } from '@traq-flavored-markdown/sdk/spi'
import { processingExtension } from '@traq-flavored-markdown/traq/processing'

export {
  analyzeMessage,
  endsWithStandaloneLink
} from '@traq-flavored-markdown/profile-traq/messages'
export { definitions, schema } from '@traq-flavored-markdown/profile-traq/nodes'
export { createRuntime as createBrowserRuntime } from '@traq-flavored-markdown/traq/browser'
export {
  createHtmlRenderer,
  createMessageRenderers,
  defineRenderPlugin,
  createMessageView
} from '@traq-flavored-markdown/profile-traq/renderer'

export type {
  RenderHandlers,
  HtmlRendererOptions,
  MessageView,
  MessageViewOptions
} from '@traq-flavored-markdown/profile-traq/renderer'

export const createRuntime = (bytes: Uint8Array) => runtime(bytes, schema)
export const createProcessingRuntime = (bytes: Uint8Array) =>
  runtime(bytes, schema, { extensions: [processingExtension] })

export const isKnownNode = schema.isKnownNode.bind(schema)
