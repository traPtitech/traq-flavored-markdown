import {
  validateLink as defaultLinkPolicy,
  validateImage as defaultStampPolicy
} from '@traq-flavored-markdown/core/html'
import type {
  Attributes,
  HtmlContent,
  HtmlSerializer,
  RenderContext,
  RenderPlugin
} from '@traq-flavored-markdown/core/renderer'
import type { Synchronous } from '@traq-flavored-markdown/core/validation'
import type { HighlightResult } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import type {
  ReferenceResolver,
  StampResolver
} from '@traq-flavored-markdown/plugin-traq/renderer'

import { resourceLabels } from '../messages/labels.js'
import { names } from '../nodes.js'
import imageDomains from './image-domains.js'

export type SynchronousSerializer<T> = HtmlSerializer<Synchronous<T>>

export type Serialization<T> = string extends T
  ? { serialize?: SynchronousSerializer<T> | undefined }
  : { serialize: SynchronousSerializer<T> }

export type HtmlRendererOptions<T = string> = PresentationOptions &
  Serialization<T> & { plugins?: readonly RenderPlugin[] }

export type MessageRendererOptions<T = string> = PresentationOptions &
  Serialization<T> & {
    plugins?: {
      shared?: readonly RenderPlugin[]
      standard?: readonly RenderPlugin[]
      condensed?: readonly RenderPlugin[]
    }
  }

export interface PresentationOptions {
  labels?:
    Partial<Record<keyof typeof resourceLabels, string | undefined>> | undefined

  links?:
    | {
        validate?: ((destination: string) => boolean) | undefined
        attributes?: Attributes | undefined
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
        render?:
          | ((
              tex: string,
              displayMode: boolean,
              ctx: RenderContext
            ) => HtmlContent)
          | undefined
        renderCondensed?:
          ((tex: string, ctx: RenderContext) => HtmlContent) | undefined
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
}

function validateImage(value: string, domains: ReadonlySet<string>) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && domains.has(url.hostname)
  } catch {
    return false
  }
}

function resolveLinkPolicies(options: PresentationOptions['links']) {
  const validateLink = options?.validate ?? defaultLinkPolicy
  const hostAttributes: Readonly<Record<string, string>> = {}

  // References and condensed image links use the host's navigation behavior.
  return {
    standard: {
      validateLink,
      linkAttributes: options?.attributes
        ? { ...options.attributes }
        : {
            target: '_blank',
            rel: 'nofollow noopener noreferrer'
          }
    },
    reference: { validateLink, linkAttributes: hostAttributes },
    condensedImage: { validateLink, linkAttributes: hostAttributes }
  }
}

/** Resolve display policy once; explicit undefined has the same meaning as omission. */
export function resolveOptions(options: PresentationOptions = {}) {
  const condensed = options.math?.renderCondensed
  const customMath = options.math?.render
  const highlight = options.code?.highlight
  const resolveReference = options.references?.resolve
  const resolveStamp = options.stamps?.resolve
  const domains = new Set(options.images?.domains ?? imageDomains)

  return {
    labels: {
      file: options.labels?.file ?? resourceLabels.file,
      message: options.labels?.message ?? resourceLabels.message,
      image: options.labels?.image ?? resourceLabels.image
    },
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
    condensedMath: condensed
      ? (tex: string, _display: boolean, ctx: RenderContext) =>
          condensed(tex, ctx)
      : customMath &&
        ((tex: string, _display: boolean, ctx: RenderContext) =>
          customMath(tex, false, ctx))
  }
}

export type ResolvedOptions = ReturnType<typeof resolveOptions>
