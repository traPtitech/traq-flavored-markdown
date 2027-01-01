import type { Node } from '@traq-flavored-markdown/core'
import type {
  RenderChange,
  RenderSession,
  RenderView
} from '@traq-flavored-markdown/core/renderer'

import type { MessageAnalysis } from '../messages/analysis.js'
import type { MessageLabels } from '../messages/labels.js'
import type { MessageRenderOptions } from '../renderer/types.js'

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

function replacements(analysis: MessageAnalysis, labels: MessageLabels) {
  const changes: RenderChange[] = []

  for (const { node, target, form } of analysis.links) {
    if (
      target.type === 'file' ||
      (target.type === 'message' && form === 'linkify')
    ) {
      changes.push({ kind: 'replaceChildren', node, text: labels[target.type] })
    }
  }

  return changes
}

/** Cache by actual suffix so equivalent choices reuse the same projection. */
export function messageViews(
  session: RenderSession,
  analysis: MessageAnalysis,
  labels: MessageLabels
) {
  const suffixStart = createSuffixSelector(analysis)
  const suffixes = new Map<
    number,
    {
      omitted: ReadonlySet<Node>
      standard?: RenderView
      condensed?: RenderView
    }
  >()
  let labelChanges: RenderChange[] | undefined

  return function view(
    mode: 'standard' | 'condensed',
    choices?: MessageRenderOptions
  ) {
    const start = suffixStart(choices)
    let suffix = suffixes.get(start)

    if (!suffix) {
      suffix = { omitted: omittedSuffix(analysis, start) }
      suffixes.set(start, suffix)
    }

    const existing = suffix[mode]
    if (existing) return existing

    const changes = Array.from<Node, RenderChange>(suffix.omitted, node => ({
      kind: 'omit',
      node
    }))

    if (mode === 'condensed') {
      labelChanges ??= replacements(analysis, labels)

      for (const change of labelChanges) {
        if (!suffix.omitted.has(change.node)) changes.push(change)
      }
    }

    const result = session.view({
      changes,
      rootSeparator: mode === 'condensed' ? ' ' : ''
    })
    suffix[mode] = result

    return result
  }
}
