import { PluginDeclaration as Declaration } from '@traq-flavored-markdown/core/definitions'
import {
  validateImage as defaultImagePolicy,
  validateLink as defaultPolicy
} from '@traq-flavored-markdown/core/html'
import { RenderPlugin } from '@traq-flavored-markdown/core/renderer'
import { PresetBuilder } from '@traq-flavored-markdown/core/renderer'
import { createRenderer } from '@traq-flavored-markdown/core/renderer'
import { names, schema } from '@traq-flavored-markdown/plugin-commonmark/nodes'

import { registerBlockHandlers } from './block.js'
import { registerInlineHandlers } from './inline.js'
import type { CommonMarkHtmlOptions } from './options.js'

export type { HighlightResult, CommonMarkHtmlOptions } from './options.js'

const declaration = Declaration.group('commonmark').plugin('core')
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
}: CommonMarkHtmlOptions = {}) {
  let result = new RenderPlugin(declaration)

  result = registerInlineHandlers(result, {
    validateLink,
    validateImage,
    imageLinkLabel,
    breaks,
    rawHtml,
    xhtmlOut,
    linkAttributes
  })

  result = registerBlockHandlers(result, {
    ...(highlight ? { highlight } : {}),
    rawHtml,
    xhtmlOut,
    isBlockSpacing
  })

  return result
}

/** Compose a standalone HTML preset with safe display defaults. */
export function createHtmlPreset(options?: CommonMarkHtmlOptions) {
  return new PresetBuilder().add(createHtmlPlugin(options)).build()
}

/** Render CommonMark with safe display defaults. */
export function createHtmlRenderer(options?: CommonMarkHtmlOptions) {
  return createRenderer(createHtmlPreset(options), {
    schema: schema.withUnknownNodes()
  })
}

/** Compose CommonMark specification handlers without display restrictions. */
export function createSpecHtmlPreset(options?: CommonMarkHtmlOptions) {
  const {
    validateLink = allowAll,
    validateImage = allowAll,
    rawHtml = 'passthrough',
    xhtmlOut = true,
    ...rest
  } = options ?? {}

  return createHtmlPreset({
    ...rest,
    validateLink,
    validateImage,
    rawHtml,
    xhtmlOut
  })
}

/** Render CommonMark specification HTML. Unsafe for untrusted input. */
export function createSpecHtmlRenderer(options?: CommonMarkHtmlOptions) {
  return createRenderer(createSpecHtmlPreset(options), {
    schema: schema.withUnknownNodes()
  })
}
