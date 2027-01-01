import type { UrlPolicy } from '@traq-flavored-markdown/core/html'
import type { Attributes } from '@traq-flavored-markdown/core/renderer'
import type {
  Reference,
  StampKind
} from '@traq-flavored-markdown/plugin-traq/nodes'

export interface ResolvedReference {
  href?: string
  label?: string
  highlight?: boolean
}

export type ReferenceResolver = (
  reference: Readonly<Reference>
) => Readonly<ResolvedReference> | undefined

export interface ResolvedStamp {
  url: string
  title?: string
}

export type NamedStamp = Extract<StampKind, { type: 'normal' | 'user' }>

export type StampResolver = (
  stamp: Readonly<NamedStamp>
) => Readonly<ResolvedStamp> | undefined

/** Ports supply display data; application state and routing stay with the caller. */
export interface TraqHtmlOptions {
  resolveReference?: ReferenceResolver | undefined
  resolveStamp?: StampResolver | undefined
  validateLink?: UrlPolicy | undefined
  linkAttributes?: Attributes
  validateStampImage?: UrlPolicy | undefined
  xhtmlOut?: boolean
}
