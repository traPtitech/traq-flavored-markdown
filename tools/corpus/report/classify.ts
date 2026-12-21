import type { Classification } from '../protocol/classification.ts'
import type { DifferenceRow } from '../protocol/comparison.ts'
import {
  filterCombinations,
  filterResultBit,
  selectedFilters
} from '../protocol/filters.ts'
import { withoutWhitespace } from './classification/html-rewrites.ts'
import { classifyHtml } from './classification/html.ts'
import { ClassificationPass } from './classification/pass.ts'
import { differenceFilterMask } from './filter.ts'
import { normalizeLinkPolicy } from './link-policy.ts'
import { classifyPlainTextMarkdown } from './plain-text-markdown.ts'

const combinations = [...filterCombinations].sort(
  (a, b) => selectedFilters(a).length - selectedFilters(b).length || b - a
)

function classifyKnownCombination(
  row: DifferenceRow,
  mask: bigint
): Classification | undefined {
  const combination = combinations.find(value =>
    Boolean(mask & filterResultBit(value))
  )
  if (!combination) return undefined

  return {
    tags: selectedFilters(combination).map(filter =>
      filter.id === 'linkedImages' && row.profile === 'inline'
        ? 'image.inline_linked'
        : filter.classification
    ),
    complete: true
  }
}

function classifyText(pass: ClassificationPass): Classification | undefined {
  const markdown = classifyPlainTextMarkdown(
    pass.source,
    pass.before,
    pass.after,
    pass.origin
  )
  if (markdown) return markdown

  const links = normalizeLinkPolicy(pass.row, pass.origin)
  if (links) pass.apply('link.policy', links.before, links.after)
}

function applyRewrites(
  pass: ClassificationPass,
  knownMask?: bigint
): Classification {
  const direct =
    pass.row.before.kind === 'html'
      ? classifyHtml(pass, knownMask)
      : classifyText(pass)
  if (direct) return direct

  pass.rewriteBoth('text.whitespace', withoutWhitespace)
  pass.rewriteBoth('text.case', value => value.toLowerCase())
  return pass.result
}

/** Classify saved before/after bytes. No current renderer or message IDs are used. */
export function classifyDifference(
  row: DifferenceRow,
  origin?: string,
  knownMask?: bigint
): Classification {
  if (row.before.kind === 'error') {
    return {
      tags: [row.after.kind === 'error' ? 'error.changed' : 'error.before'],
      complete: true
    }
  }

  if (row.after.kind === 'error') {
    return { tags: ['error.after'], complete: true }
  }

  if (row.before.kind !== row.after.kind) {
    return { tags: ['error.kind'], complete: true }
  }

  const pass = new ClassificationPass(row, origin, false)
  const result = applyRewrites(pass, knownMask)
  if (result.complete) return result

  const mask = knownMask ?? differenceFilterMask(row, origin)
  const known = classifyKnownCombination(row, mask)
  if (known) return known

  // Unmeasured edits are evidence only when the whole chain matches exactly.
  if (pass.skipped && row.before.kind === 'html') {
    const retried = applyRewrites(
      new ClassificationPass(row, origin, true),
      mask
    )
    if (retried.complete) return retried
  }

  return result
}
