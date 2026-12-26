import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state'

import type { MarkdownServices as HostServices } from '../../types.js'
import { transactionMetadata } from '../input/metadata.js'

export type MarkdownServices = HostServices & {
  reportError?: (
    cause: unknown,
    operation?: 'preview' | 'analysis' | 'lineBreak'
  ) => void
}
const key = new PluginKey<MarkdownServices>('markdownServices')
export const refreshMarkdown = transactionMetadata<true>(key)

export const markdownServicesPlugin = (
  services: MarkdownServices | (() => MarkdownServices)
) =>
  new Plugin({
    key,
    state: {
      init: () => (typeof services === 'function' ? services() : services),
      apply: (_transaction, current) => current
    }
  })

export const getMarkdownServices = (state: EditorState) => key.getState(state)

export function requireMarkdownServices(state: EditorState): MarkdownServices {
  const services = getMarkdownServices(state)
  if (!services) {
    throw new Error('Markdown services are required')
  }

  return services
}
