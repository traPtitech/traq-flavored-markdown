import type { ReadonlyNode } from '@traq-flavored-markdown/core/renderer'

/** HTML returned by a highlighter is trusted. `block` includes its own `<pre>`. */
export type HighlightResult =
  { kind: 'content'; html: string } | { kind: 'block'; html: string }

export type ResolvedOptions<K extends keyof CommonMarkHtmlOptions> = {
  [P in K]-?: Exclude<CommonMarkHtmlOptions[P], undefined>
}

export interface CommonMarkHtmlOptions {
  validateLink?: ((destination: string) => boolean) | undefined
  validateImage?: ((destination: string) => boolean) | undefined
  imageLinkLabel?: string
  breaks?: boolean | undefined
  rawHtml?: 'passthrough' | 'escape' | undefined
  xhtmlOut?: boolean | undefined

  /** Return highlighted HTML, or nothing to use escaped code. */
  highlight?(code: string, language: string): HighlightResult | undefined

  linkAttributes?: Readonly<Record<string, string>>

  /** Identify extension nodes that supply their own spacing inside tight lists. */
  isBlockSpacing?(node: ReadonlyNode): boolean
}
