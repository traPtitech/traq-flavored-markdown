import type {
  DocumentContext,
  DocumentInput,
  DocumentSchema,
  ReadonlyNode
} from '@traq-flavored-markdown/core'
import { validateLink as defaultLinkPolicy } from '@traq-flavored-markdown/core/html'

import { definitions, names, schema } from '../../nodes.js'
import { type ResourceCard, parseResourceCardUrl } from './cards.js'

const defaultSchema = schema.withUnknownNodes()

export interface MessageLink {
  readonly card: ResourceCard
  readonly form: 'explicit' | 'autolink' | 'linkify'
}

/** Semantic targets; presentation overlays are built independently by each view. */
export interface MessageAnalysis {
  readonly context: DocumentContext
  readonly links: ReadonlyMap<ReadonlyNode, MessageLink>
  readonly cards: readonly ResourceCard[]
  readonly endsWithResourceCard: boolean
}

function isStandaloneLink(
  node: ReadonlyNode,
  previous: ReadonlyNode | undefined,
  links: ReadonlyMap<ReadonlyNode, MessageLink>
): boolean {
  return (
    links.get(node)?.form === 'linkify' &&
    (!previous || previous.kind === names.Softbreak)
  )
}

/** Analyze each visible link once without making rendering choices. */
export function analyzeMessage(
  input: DocumentInput,
  origin: string,
  validateLink: (value: string) => boolean = defaultLinkPolicy,
  documentSchema: DocumentSchema = defaultSchema
): MessageAnalysis {
  const context = documentSchema.createDocument(input)
  const links = new Map<ReadonlyNode, MessageLink>()
  const cards: ResourceCard[] = []
  const identities = new Set<string>()

  for (const node of context.walk(
    undefined,
    node => node.kind !== names.Spoiler && node.kind !== names.Image
  )) {
    if (
      context.matches(node, definitions.Link) &&
      validateLink(node.data.destination)
    ) {
      const value = parseResourceCardUrl(node.data.destination, origin)
      if (!value) continue

      const card = Object.freeze(value)
      links.set(node, Object.freeze({ card, form: node.data.form }))

      const identity =
        card.type === 'url' ? undefined : `${card.type}:${card.id}`

      if (identity === undefined || !identities.has(identity)) {
        cards.push(card)
        if (identity !== undefined) identities.add(identity)
      }
    }
  }

  const blocks = context.document.children.filter(
    node => node.kind !== names.BlankLine
  )

  const paragraph = blocks.at(-1)

  const children =
    paragraph?.kind === names.Paragraph ? (paragraph.children ?? []) : []

  const last = children.at(-1)

  return Object.freeze({
    context,
    links,
    cards: Object.freeze(cards),
    endsWithResourceCard:
      !!last && isStandaloneLink(last, children.at(-2), links)
  })
}

/** Uses the same semantic analysis as prepared message views. */
export function endsWithResourceCard(
  input: DocumentInput,
  origin: string,
  validateLink: (value: string) => boolean = defaultLinkPolicy
): boolean {
  return analyzeMessage(input, origin, validateLink).endsWithResourceCard
}
