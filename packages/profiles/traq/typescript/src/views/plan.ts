import type { Node } from '@traq-flavored-markdown/core'

import type { MessageAnalysis } from '../messages/analysis.js'
import { resourceLabels } from '../messages/labels.js'
import type { MessageRenderOptions } from '../renderer/types.js'

type Labels = Readonly<{ file: string; message: string }>

/** Only the final run of one resource kind, or the full card suffix, can be hidden. */
function createSuffixSelector({ trailingLinks }: MessageAnalysis) {
  const end = trailingLinks.length
  const last = trailingLinks.at(-1)?.target.type
  if (!last || last === 'url') return () => end

  let sameKindStart = end
  while (
    sameKindStart &&
    trailingLinks[sameKindStart - 1]!.target.type === last
  ) {
    sameKindStart--
  }

  let cardsStart = sameKindStart
  while (cardsStart && trailingLinks[cardsStart - 1]!.target.type !== 'url') {
    cardsStart--
  }

  return ({ omitTrailingLinks }: MessageRenderOptions = {}) => {
    if (!omitTrailingLinks) return cardsStart
    if (!omitTrailingLinks.includes(last)) return end

    return omitTrailingLinks.includes(last === 'file' ? 'message' : 'file')
      ? cardsStart
      : sameKindStart
  }
}

function omittedSuffix(
  { document, trailingLinks }: MessageAnalysis,
  start: number
) {
  const omitted = new Set<Node>()

  for (let i = start; i < trailingLinks.length; i++) {
    const { node } = trailingLinks[i]!
    const previous = document.previousSiblingOf(node)
    if (previous) omitted.add(previous)

    omitted.add(node)
  }

  const first = trailingLinks[start]
  if (first) {
    const paragraph = document.parentOf(first.node)!

    for (
      let next = document.nextSiblingOf(paragraph);
      next;
      next = document.nextSiblingOf(next)
    ) {
      omitted.add(next)
    }
  }

  return omitted
}

export function messageRenderPlan(
  analysis: MessageAnalysis,
  labels: Labels = resourceLabels,
  choices?: MessageRenderOptions
) {
  const omittedNodes = omittedSuffix(
    analysis,
    createSuffixSelector(analysis)(choices)
  )
  const childText = new Map<Node, string>()

  for (const { node, target, form } of analysis.links) {
    if (
      target.type === 'file' ||
      (target.type === 'message' && form === 'linkify')
    ) {
      childText.set(node, labels[target.type])
    }
  }

  return { roots: analysis.document.children, omittedNodes, childText }
}
