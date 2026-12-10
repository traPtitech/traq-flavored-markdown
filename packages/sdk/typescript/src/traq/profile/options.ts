import type { DocumentSchema } from '@traq-flavored-markdown/core'
import {
  validateLink as defaultLinkPolicy,
  validateImage as defaultStampPolicy
} from '@traq-flavored-markdown/core/html'
import type { RenderPlugin } from '@traq-flavored-markdown/core/renderer'
import type { HighlightResult } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { names } from '@traq-flavored-markdown/plugin-traq/nodes'
import type {
  ReferenceResolver,
  StampResolver
} from '@traq-flavored-markdown/plugin-traq/renderer'

import { schema } from '../../generated/nodes.js'
import { resourceLabels } from '../messages/labels.js'
import imageDomains from './image-domains.js'

export interface HtmlPlugins {
  common: RenderPlugin
  extensions: RenderPlugin
  traq: RenderPlugin
}

export interface HtmlRendererOptions {
  /** Application node contracts, independent of HTML handlers. */
  schema?: DocumentSchema
  labels?: Partial<Record<keyof typeof resourceLabels, string>>

  links?: {
    validate?(destination: string): boolean
    attributes?: Readonly<Record<string, string>>
  }

  images?: {
    validate?(destination: string): boolean
    domains?: readonly string[]
  }

  code?: {
    highlight?(code: string, language: string): HighlightResult | undefined
  }

  math?: {
    render?(tex: string, displayMode: boolean): string
    renderCondensed?(tex: string): string
  }

  references?: { resolve?: ReferenceResolver }

  stamps?: {
    resolve?: StampResolver
    validateUrl?(destination: string): boolean
  }

  presentation?: {
    breaks?: boolean
    rawHtml?: 'passthrough' | 'escape'
    xhtmlOut?: boolean
  }

  /** Additional handlers for nodes outside the built-in plugins. */
  plugins?: readonly RenderPlugin[]
  /** Return customized built-in handlers for the preset. */
  configurePlugins?: (plugins: HtmlPlugins) => HtmlPlugins
}

function validateImage(value: string, domains: ReadonlySet<string>) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && domains.has(url.hostname)
  } catch {
    return false
  }
}

function resolveLinkPolicies(options: HtmlRendererOptions['links']) {
  const validateLink = options?.validate ?? defaultLinkPolicy
  const hostAttributes: Readonly<Record<string, string>> = {}

  // References and condensed image links use the host's navigation behavior.
  return {
    standard: {
      validateLink,
      linkAttributes: options?.attributes ?? {
        target: '_blank',
        rel: 'nofollow noopener noreferrer'
      }
    },
    reference: { validateLink, linkAttributes: hostAttributes },
    condensedImage: { validateLink, linkAttributes: hostAttributes }
  }
}

/** Resolve display policy once; explicit undefined has the same meaning as omission. */
export function resolveOptions(options: HtmlRendererOptions = {}) {
  const customMath = options.math?.render
  const domains = new Set(options.images?.domains ?? imageDomains)

  return {
    schema: options.schema ?? schema.withUnknownNodes(),
    labels: {
      file: options.labels?.file ?? resourceLabels.file,
      message: options.labels?.message ?? resourceLabels.message,
      image: options.labels?.image ?? resourceLabels.image
    },
    plugins: options.plugins ?? [],
    configurePlugins: options.configurePlugins,
    breaks: options.presentation?.breaks ?? true,
    rawHtml: options.presentation?.rawHtml ?? 'escape',
    xhtmlOut: options.presentation?.xhtmlOut ?? false,
    highlight: options.code?.highlight,
    links: resolveLinkPolicies(options.links),
    validateImage:
      options.images?.validate ??
      ((value: string) => validateImage(value, domains)),
    validateStampImage: options.stamps?.validateUrl ?? defaultStampPolicy,
    resolveReference: options.references?.resolve,
    resolveStamp: options.stamps?.resolve,
    isBlockSpacing: (node: { kind: string }) => node.kind === names.BlankLine,
    math: customMath,
    condensedMath:
      options.math?.renderCondensed ??
      (customMath ? (tex: string) => customMath(tex, false) : undefined)
  }
}

export type ResolvedOptions = ReturnType<typeof resolveOptions>
