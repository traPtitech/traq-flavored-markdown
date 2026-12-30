import {
  validateImage as defaultImagePolicy,
  validateLink as defaultPolicy
} from '@traq-flavored-markdown/core/html'
import {
  type RenderPlugin,
  createRenderer,
  defineRenderPlugin
} from '@traq-flavored-markdown/core/renderer'
import { names } from '@traq-flavored-markdown/plugin-commonmark/nodes'

import { registerBlockHandlers } from './block.js'
import { registerInlineHandlers } from './inline.js'
import type { CommonMarkHtmlOptions } from './options.js'

export { type ImageLinkOptions, renderImageLink } from './inline.js'
export type { HighlightResult, CommonMarkHtmlOptions } from './options.js'

const allowAll = () => true

export { names as nodes }

/** Compose CommonMark handlers with safe display defaults. */
export function createHtmlPlugin({
  validateLink = defaultPolicy,
  validateImage = defaultImagePolicy,
  imageLinkLabel = 'Image',
  breaks = false,
  rawHtml = 'escape',
  xhtmlOut = false,
  highlight,
  isBlockSpacing = () => false,
  linkAttributes = {}
}: CommonMarkHtmlOptions = {}): RenderPlugin {
  return defineRenderPlugin(handlers => {
    registerInlineHandlers(handlers, {
      validateLink,
      validateImage,
      imageLinkLabel,
      breaks,
      rawHtml,
      xhtmlOut,
      linkAttributes
    })

    registerBlockHandlers(handlers, {
      ...(highlight ? { highlight } : {}),
      rawHtml,
      xhtmlOut,
      isBlockSpacing
    })
  })
}

/** Render CommonMark with safe display defaults. */
export function createHtmlRenderer(options?: CommonMarkHtmlOptions) {
  return createRenderer(createHtmlPlugin(options))
}

/** Compose CommonMark specification handlers without display restrictions. */
export function createSpecHtmlPlugin(options?: CommonMarkHtmlOptions) {
  const {
    validateLink = allowAll,
    validateImage = allowAll,
    rawHtml = 'passthrough',
    xhtmlOut = true,
    ...rest
  } = options ?? {}

  return createHtmlPlugin({
    ...rest,
    validateLink,
    validateImage,
    rawHtml,
    xhtmlOut
  })
}

/** Render CommonMark specification HTML. Unsafe for untrusted input. */
export function createSpecHtmlRenderer(options?: CommonMarkHtmlOptions) {
  return createRenderer(createSpecHtmlPlugin(options))
}
