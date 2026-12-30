import type { UrlPolicy } from '@traq-flavored-markdown/core/html'
import type {
  Attributes,
  HtmlContent,
  Node
} from '@traq-flavored-markdown/core/renderer'

export interface HighlightResult {
  content: HtmlContent
  language?: string
  caption?: string
  preClass?: string
}

export type ResolvedOptions<K extends keyof CommonMarkHtmlOptions> = {
  [P in K]-?: Exclude<CommonMarkHtmlOptions[P], undefined>
}

export interface CommonMarkHtmlOptions {
  validateLink?: UrlPolicy | undefined
  validateImage?: UrlPolicy | undefined
  imageLinkLabel?: string
  breaks?: boolean | undefined
  rawHtml?: 'passthrough' | 'escape' | undefined
  xhtmlOut?: boolean | undefined

  /** The handler owns the block and escapes plain strings. */
  highlight?:
    | ((code: string, language: string) => HighlightResult | undefined)
    | undefined

  linkAttributes?: Attributes

  /** Identify extension nodes that supply their own spacing inside tight lists. */
  isBlockSpacing?(node: Node): boolean
}
