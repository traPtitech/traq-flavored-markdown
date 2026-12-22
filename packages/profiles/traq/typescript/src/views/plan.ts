import type { Node } from '@traq-flavored-markdown/core'

import {
  type MessageAnalysis,
  trailingParagraph,
  trailingStandaloneLink
} from '../messages/analysis.js'
import { resourceLabels } from '../messages/labels.js'
import type { MessageRenderOptions } from '../renderer/types.js'

/** Build view choices from a reusable semantic result. */
export function messageRenderPlan(
  analysis: MessageAnalysis,
  labels: Readonly<{ file: string; message: string }> = resourceLabels,
  { omitTrailingLinks = ['file', 'message'] }: MessageRenderOptions = {}
) {
  const children = analysis.document.children
  const omittedNodes = new Set<Node>()
  const childText = new Map<Node, string>()

  for (const [node, { target, form }] of analysis.links) {
    if (target.type === 'file') {
      childText.set(node, labels.file)
    } else if (target.type === 'message' && form === 'linkify') {
      childText.set(node, labels.message)
    }
  }

  const paragraph = trailingParagraph(analysis.document)

  if (paragraph) {
    let end = paragraph.children.length

    while (end > 0) {
      const link = trailingStandaloneLink(
        paragraph.children,
        analysis.links,
        end
      )
      if (
        !link ||
        link.target.type === 'url' ||
        !omitTrailingLinks.includes(link.target.type)
      ) {
        break
      }

      end = link.from
    }

    if (end < paragraph.children.length) {
      for (const node of paragraph.children.slice(end)) {
        omittedNodes.add(node)
      }

      for (const node of children.slice(paragraph.index + 1)) {
        omittedNodes.add(node)
      }
    }
  }

  return {
    roots: children.filter(node => !omittedNodes.has(node)),
    omittedNodes,
    childText
  }
}
