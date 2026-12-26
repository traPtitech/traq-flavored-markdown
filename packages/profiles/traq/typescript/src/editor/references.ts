import type { Document } from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'
import type {
  EditorReferences,
  InputPart,
  ReferenceCodec,
  ReferenceMatch,
  ReferenceReplacement,
  SourceAnalysis
} from '@traq-flavored-markdown/editor-core'
import type { Reference } from '@traq-flavored-markdown/plugin-traq/nodes'
import { MarkdownError, type Parser } from '@traq-flavored-markdown/sdk'

import { type NodeVariant, definitions, names } from '../nodes.js'
import { isLiteralNode } from './source.js'

type TraqReference = Readonly<Reference>

const authoredLabel = (reference: TraqReference) => reference.label

function encode({ type, id, label }: TraqReference) {
  if (!definitions.Reference.validateData({ type, id, label })) {
    throw new TypeError('Invalid traQ reference')
  }

  utf8ByteLength(id)
  utf8ByteLength(label)
  return '!' + JSON.stringify({ type, raw: label, id })
}

function normalize(
  parts: readonly InputPart<TraqReference>[],
  analysis?: SourceAnalysis
) {
  if (!analysis) return []

  const changes: ReferenceReplacement[] = []
  const { document } = analysis
  let index = 0
  let offset = 0

  // Walk the projected text alongside the AST. Preview overrides can hide literal nodes.
  for (const node of document.walk()) {
    if (!isLiteralNode(node)) continue
    const { from, to } = document.source.utf16Range(node.span)

    while (offset < to && index < parts.length) {
      const part = parts[index]!

      if (part.type === 'text') {
        offset += part.text.length
      } else {
        if (offset >= from) {
          changes.push({ index, text: authoredLabel(part.reference) })
        }

        offset++
      }

      index++
    }
  }

  return changes
}

export function createTraqReferences({
  parser,
  label = authoredLabel
}: {
  parser: Pick<Parser<Document<NodeVariant>>, 'parse'>
  label?: (reference: TraqReference) => string
}): EditorReferences<TraqReference> {
  const codec: ReferenceCodec<TraqReference> = {
    scan(source) {
      if (!source.includes('!{')) return []

      let document: Document<NodeVariant>

      try {
        document = parser.parse(source)
      } catch (cause) {
        if (cause instanceof MarkdownError && cause.code === 'resource_limit') {
          return { deferred: true, cause }
        }

        throw cause
      }

      const matches: ReferenceMatch<TraqReference>[] = []

      for (const node of document.walk()) {
        if (node.kind !== names.Reference) continue

        matches.push({
          ...document.source.utf16Range(node.span),
          reference: node.data
        })
      }

      return matches
    },
    encode
  }

  return Object.freeze({
    codec: Object.freeze(codec),
    label,
    editText: authoredLabel,
    normalize
  })
}
