import type { DocumentSchema } from '@traq-flavored-markdown/core'
import {
  validateLink as defaultLinkPolicy,
  validateImage as defaultStampPolicy
} from '@traq-flavored-markdown/core/html'
import type { RenderPlugin } from '@traq-flavored-markdown/core/renderer'
import type {
  Reference,
  StampKind
} from '@traq-flavored-markdown/plugin-traq/nodes'

import { names } from '../../nodes.js'
import { resourceLabels } from '../messages/labels.js'
import imageDomains from './image-domains.js'

type HighlightResult =
  { kind: 'content'; html: string } | { kind: 'block'; html: string }
type ReferenceResolver = (
  reference: Readonly<Reference>
) => { href?: string; label?: string; highlight?: boolean } | undefined
type StampResolver = (
  stamp: Readonly<Extract<StampKind, { type: 'normal' | 'user' }>>
) => { url: string; title?: string } | undefined

export interface HtmlPlugins {
  common: RenderPlugin
  extensions: RenderPlugin
  traq: RenderPlugin
}

export interface HtmlRendererOptions {
  /** Application node contracts, independent of HTML handlers. */
  schema?: DocumentSchema | undefined
  labels?:
    Partial<Record<keyof typeof resourceLabels, string | undefined>> | undefined

  links?:
    | {
        validate?: ((destination: string) => boolean) | undefined
        attributes?: Readonly<Record<string, string>> | undefined
      }
    | undefined

  images?:
    | { validate(destination: string): boolean; domains?: undefined }
    | { validate?: undefined; domains?: readonly string[] | undefined }
    | undefined

  code?:
    | {
        highlight?:
          | ((code: string, language: string) => HighlightResult | undefined)
          | undefined
      }
    | undefined

  math?:
    | {
        render?: ((tex: string, displayMode: boolean) => string) | undefined
        renderCondensed?: ((tex: string) => string) | undefined
      }
    | undefined

  references?: { resolve?: ReferenceResolver | undefined } | undefined

  stamps?:
    | {
        resolve?: StampResolver | undefined
        validateUrl?: ((destination: string) => boolean) | undefined
      }
    | undefined

  presentation?:
    | {
        breaks?: boolean | undefined
        rawHtml?: 'passthrough' | 'escape' | undefined
        xhtmlOut?: boolean | undefined
      }
    | undefined

  /** Additional handlers for nodes outside the built-in plugins. */
  plugins?: readonly RenderPlugin[] | undefined
  /** Return customized built-in handlers for the preset. */
  configurePlugins?: ((plugins: HtmlPlugins) => HtmlPlugins) | undefined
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
  const highlight = options.code?.highlight
  const resolveReference = options.references?.resolve
  const resolveStamp = options.stamps?.resolve
  const domains = new Set(options.images?.domains ?? imageDomains)

  return {
    schema: options.schema,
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
    ...(highlight ? { highlight } : {}),
    links: resolveLinkPolicies(options.links),
    validateImage:
      options.images?.validate ??
      ((value: string) => validateImage(value, domains)),
    validateStampImage: options.stamps?.validateUrl ?? defaultStampPolicy,
    ...(resolveReference ? { resolveReference } : {}),
    ...(resolveStamp ? { resolveStamp } : {}),
    isBlockSpacing: (node: { kind: string }) => node.kind === names.BlankLine,
    math: customMath,
    condensedMath:
      options.math?.renderCondensed ??
      (customMath ? (tex: string) => customMath(tex, false) : undefined)
  }
}

export type ResolvedOptions = ReturnType<typeof resolveOptions>
