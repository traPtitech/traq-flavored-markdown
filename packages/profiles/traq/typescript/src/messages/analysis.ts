import type { Document, Node } from '@traq-flavored-markdown/core'
import {
  validateLink as defaultLinkPolicy,
  evaluateUrlPolicy
} from '@traq-flavored-markdown/core/html'
import type {
  LinkDestination,
  LinkForm
} from '@traq-flavored-markdown/plugin-commonmark/nodes'

import { definitions, names } from '../nodes.js'
import { type TraqLink, parseResourceLink } from './resource-links.js'

export type MessageResourceLink =
  | TraqLink
  | {
      readonly type: 'url'
      readonly form: LinkForm
      readonly destination: Readonly<LinkDestination>
    }

export interface MessageLink {
  readonly target: MessageResourceLink
  readonly form: LinkForm
}

/** Semantic targets; presentation overlays are built independently by each view. */
export interface MessageAnalysis {
  readonly document: Document
  readonly links: ReadonlyMap<Node, MessageLink>
  readonly resourceLinks: readonly MessageResourceLink[]
  readonly endsWithStandaloneLink: boolean
}

export function trailingParagraph(document: Document) {
  const { children } = document
  let index = children.length - 1

  while (children[index]?.kind === names.BlankLine) index--

  const paragraph = children[index]
  if (paragraph?.kind !== names.Paragraph || !paragraph.children) return

  return { index, children: paragraph.children }
}

/** Inspect the last line of a paragraph prefix, including its leading break. */
export function trailingStandaloneLink(
  children: readonly Node[],
  links: ReadonlyMap<Node, MessageLink>,
  end = children.length
) {
  const node = children[end - 1]
  if (!node) return

  const link = links.get(node)
  if (link?.form !== 'linkify') return

  if (
    link.target.type === 'url' &&
    link.target.destination.kind === 'bareDomain'
  ) {
    return
  }

  const previous = children[end - 2]
  if (
    previous &&
    previous.kind !== names.Softbreak &&
    previous.kind !== names.Hardbreak
  ) {
    return
  }

  return { target: link.target, from: previous ? end - 2 : end - 1 }
}

/** Analyze each visible link once without making rendering choices. */
export function analyzeMessage(
  document: Document,
  origin: string,
  validateLink: (value: string) => boolean = defaultLinkPolicy
): MessageAnalysis {
  const links = new Map<Node, MessageLink>()
  const resourceLinks: MessageResourceLink[] = []

  for (const node of document.walk(
    undefined,
    node => node.kind !== names.Spoiler && node.kind !== names.Image
  )) {
    if (document.matches(node, definitions.Link)) {
      const { destination, form } = node.data
      if (!evaluateUrlPolicy(validateLink, destination.url)) continue

      const value = parseResourceLink(destination.url, origin)
      if (!value) continue

      if (
        value.type !== 'url' &&
        form === 'linkify' &&
        destination.kind === 'bareDomain'
      ) {
        continue
      }

      const target = Object.freeze(
        value.type === 'url' ? { type: value.type, form, destination } : value
      )
      links.set(node, Object.freeze({ target, form }))

      resourceLinks.push(target)
    }
  }

  const paragraph = trailingParagraph(document)

  return Object.freeze({
    document,
    links,
    resourceLinks: Object.freeze(resourceLinks),
    endsWithStandaloneLink:
      !!paragraph && !!trailingStandaloneLink(paragraph.children, links)
  })
}

/** Uses the same semantic analysis as prepared message views. */
export function endsWithStandaloneLink(
  input: Document,
  origin: string,
  validateLink: (value: string) => boolean = defaultLinkPolicy
): boolean {
  return analyzeMessage(input, origin, validateLink).endsWithStandaloneLink
}
