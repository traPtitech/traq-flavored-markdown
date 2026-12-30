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
  | Readonly<TraqLink>
  | {
      readonly type: 'url'
      readonly form: LinkForm
      readonly destination: Readonly<LinkDestination>
    }

export interface MessageLink {
  readonly node: Node
  readonly target: MessageResourceLink
  readonly form: LinkForm
}

/** Semantic targets; presentation overlays are built independently by each view. */
export interface MessageAnalysis {
  readonly document: Document
  readonly links: readonly MessageLink[]
  /** Contiguous standalone links at the end, in source order. */
  readonly trailingLinks: readonly MessageLink[]
  readonly resourceLinks: readonly MessageResourceLink[]
  readonly endsWithStandaloneLink: boolean
}

function trailingLinks(
  document: Document,
  links: ReadonlyMap<Node, MessageLink>
) {
  const roots = document.children
  let index = roots.length - 1

  while (roots[index]?.kind === names.BlankLine) index--

  const paragraph = roots[index]
  const result: MessageLink[] = []

  if (paragraph?.kind === names.Paragraph) {
    const { children } = paragraph

    for (let i = children.length - 1; i >= 0; i -= 2) {
      const link = links.get(children[i]!)
      if (!link || link.form !== 'linkify') break

      if (
        link.target.type === 'url' &&
        link.target.destination.kind === 'bareDomain'
      ) {
        break
      }

      const previous = children[i - 1]
      if (
        previous &&
        previous.kind !== names.Softbreak &&
        previous.kind !== names.Hardbreak
      ) {
        break
      }

      result.push(link)
    }
  }

  return Object.freeze(result.reverse())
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
      links.set(node, Object.freeze({ node, target, form }))

      resourceLinks.push(target)
    }
  }

  const trailing = trailingLinks(document, links)

  return Object.freeze({
    document,
    links: Object.freeze(Array.from(links.values())),
    trailingLinks: trailing,
    resourceLinks: Object.freeze(resourceLinks),
    endsWithStandaloneLink: trailing.length > 0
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
