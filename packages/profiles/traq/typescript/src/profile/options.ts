import type { UrlPolicy } from '@traq-flavored-markdown/core/html'
import type {
  Attributes,
  HtmlContent,
  HtmlSerializer,
  RenderContext,
  RenderPlugin
} from '@traq-flavored-markdown/core/renderer'
import type { Synchronous } from '@traq-flavored-markdown/core/validation'
import type { CommonMarkHtmlOptions } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import type { ExtensionsHtmlOptions } from '@traq-flavored-markdown/plugin-extensions/renderer'
import type {
  ReferenceResolver,
  StampResolver
} from '@traq-flavored-markdown/plugin-traq/renderer'

import type { resourceLabels } from '../messages/labels.js'

export type Highlight = NonNullable<CommonMarkHtmlOptions['highlight']>
export type MathRenderer = NonNullable<ExtensionsHtmlOptions['math']>
export type CondensedMathRenderer = (
  tex: string,
  ctx: RenderContext
) => HtmlContent

export type SynchronousSerializer<T> = HtmlSerializer<Synchronous<T>>

type Serialization<T> = string extends T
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

export type ImageOptions =
  | { validate: UrlPolicy; domains?: undefined }
  | { validate?: undefined; domains?: readonly string[] | undefined }

export interface PresentationOptions {
  labels?:
    Partial<Record<keyof typeof resourceLabels, string | undefined>> | undefined

  links?:
    | {
        validate?: UrlPolicy | undefined
        attributes?: Attributes | undefined
      }
    | undefined

  images?: ImageOptions | undefined

  code?: { highlight?: Highlight | undefined } | undefined

  math?:
    | {
        render?: MathRenderer | undefined
        renderCondensed?: CondensedMathRenderer | undefined
      }
    | undefined

  references?: { resolve?: ReferenceResolver | undefined } | undefined

  stamps?:
    | {
        resolve?: StampResolver | undefined
        validateUrl?: UrlPolicy | undefined
      }
    | undefined

  presentation?:
    Pick<CommonMarkHtmlOptions, 'breaks' | 'rawHtml' | 'xhtmlOut'> | undefined
}
