import type { Classification } from '../../protocol/classification.ts'
import { filterResultBit, filterSelectionBit } from '../../protocol/filters.ts'
import { normalizeLinkedImages } from '../filter.ts'
import { normalizeHtmlSerialization } from '../html.ts'
import { normalizeKatexErrors } from '../katex.ts'
import { normalizeLinkPolicy } from '../link-policy.ts'
import { normalizeNestedLinks } from '../nested-links.ts'
import {
  normalizeColorStampNotation,
  normalizeUrlLabelEscapeCase,
  projectEmptyImages,
  projectHexStampRecognition,
  projectImageFallback,
  projectInvalidUrlLabels,
  projectZeroWidthUrlBoundaries,
  stripUnsupportedAnchors
} from '../rendered-markdown.ts'
import {
  colorSpelling,
  inlineImages,
  inlineResourceLabels,
  inlineResourceTails,
  rewritePlainText,
  stripDisallowedLinkDestinations,
  withoutElements,
  withoutWhitespace
} from './html-rewrites.ts'
import type { ClassificationPass } from './pass.ts'

const spellingBit = filterResultBit(filterSelectionBit('htmlSerialization'))

function classifyStamps(pass: ClassificationPass) {
  if (!/message-emoji/.test(pass.before + pass.after)) return

  pass.rewriteBoth('stamp.color_notation', normalizeColorStampNotation)

  if (pass.before !== pass.after) {
    pass.rewriteBoth('stamp.hex_case', value => colorSpelling(value, false))
    pass.rewriteBoth('stamp.hsl_spaces', value => colorSpelling(value, true))
  }
}

const unlabeledCode =
  '<pre class="traq-code traq-lang"><code class="lang-undefined">'

function classifyCodeLanguage(pass: ClassificationPass) {
  if (!pass.inline && pass.before.includes(unlabeledCode)) {
    pass.rewriteBefore(
      'html.code_language',
      pass.before.replaceAll(
        unlabeledCode,
        '<pre class="traq-code traq-lang"><code>'
      )
    )
  }
}

function classifyImages(pass: ClassificationPass) {
  const { source, inline } = pass
  const original = pass.before

  pass.rewriteBoth(inline ? 'image.inline_linked' : 'image.linked', value =>
    normalizeLinkedImages(value, inline)
  )

  if (!inline && original.includes('[!<a ')) {
    pass.rewriteBefore('image.linked', normalizeLinkedImages(original, true))
  }

  if (!inline && pass.before.includes('!<a ')) {
    pass.rewriteBefore(
      'image.fallback_label',
      projectImageFallback(source, pass.before)
    )
  }

  if (!inline) return

  pass.rewriteBoth('image.inline', inlineImages)
  if (pass.before.includes('!<a ') && pass.after.includes('[[画像]]')) {
    pass.rewriteBefore(
      'image.fallback_label',
      projectImageFallback(source, pass.before, true)
    )
  }
}

function classifyInlineContent(pass: ClassificationPass) {
  const { source, origin } = pass
  pass.rewriteBefore(
    'reference.inline_label',
    inlineResourceLabels(source, pass.before, pass.after, origin)
  )
  pass.rewriteBefore(
    'reference.inline_tail',
    inlineResourceTails(source, pass.before, pass.after, origin)
  )

  if (pass.before !== pass.after) {
    pass.rewriteBefore(
      'reference.inline_tail',
      inlineResourceTails(source, pass.before, pass.after, origin, true)
    )
  }

  if ((source.match(/^\s*\d+[.)]\s+/gm)?.length ?? 0) >= 2) {
    pass.rewriteBoth('block.numbering', html =>
      rewritePlainText(html, value =>
        value.replace(/\b\d+[.)](?=[ \t])/g, '#.')
      )
    )
  }
}

function classifyLinks(pass: ClassificationPass) {
  const nested = normalizeNestedLinks(pass.row)
  const accepted =
    nested && pass.apply('reference.nested', nested.before, nested.after)

  if (accepted && !pass.inline && pass.before.includes('!<a ')) {
    pass.rewriteBefore(
      'image.fallback_label',
      projectImageFallback(pass.source, pass.before)
    )
  }

  const links = normalizeLinkPolicy(pass.row, pass.origin)
  if (links) {
    pass.apply(
      links.changes.length ? links.changes : 'link.policy',
      links.before,
      links.after
    )
  }
}

function classifyDiagnostics(pass: ClassificationPass) {
  const left = normalizeKatexErrors(pass.before, 'title')
  const right = normalizeKatexErrors(pass.after, 'title')

  if (left && right && left.errors > 0 && left.errors === right.errors) {
    pass.apply('math.diagnostic_title', left.value, right.value)
  }

  // Serialization can expose a remaining diagnostic difference. The counts belong to the original markup.
  pass.rewriteBoth('html.serialization', normalizeHtmlSerialization)

  if (!left || !right) return

  if (left.errors !== right.errors) {
    pass.record(
      left.errors < right.errors ? 'math.regression' : 'math.recovery'
    )
  } else if (left.errors > 0 && pass.before !== pass.after) {
    pass.rewriteBoth(
      'math.diagnostic',
      value => normalizeKatexErrors(value)?.value
    )
  }
}

function classifyRenderedMarkdown(pass: ClassificationPass) {
  const { source, inline } = pass
  pass.rewriteBoth('link.percent_label_case', value =>
    normalizeUrlLabelEscapeCase(source, value)
  )

  if (!inline && pass.before !== pass.after) {
    // Both spellings are alternatives for the same pre-rewrite image.
    const original = pass.before
    for (const prefix of ['!', ''] as const) {
      pass.rewriteBefore(
        'image.empty_destination',
        projectEmptyImages(source, original, prefix)
      )
    }

    pass.rewriteBefore(
      'stamp.hex_recognition',
      projectHexStampRecognition(source, pass.before, pass.after)
    )
    pass.rewriteBefore(
      'link.invalid_utf8_label',
      projectInvalidUrlLabels(source, pass.before, pass.after)
    )
    pass.rewriteBefore(
      'link.zero_width_boundary',
      projectZeroWidthUrlBoundaries(source, pass.before, pass.after)
    )
    pass.rewriteBefore(
      'link.unsupported_anchor',
      stripUnsupportedAnchors(source, pass.before)
    )
  }

  if (pass.before === pass.after) return

  const stripped = stripDisallowedLinkDestinations(source, pass.before, !inline)
  if (
    stripped === pass.after ||
    (!inline &&
      stripped !== undefined &&
      withoutWhitespace(stripped) === withoutWhitespace(pass.after))
  ) {
    pass.rewriteBefore('link.explicit_scheme', stripped)
  }
}

const blocks = [
  ['block.breaks', ['br']],
  ['block.paragraph', ['p']],
  ['block.quote', ['blockquote']],
  ['block.list', ['ul', 'ol', 'li']],
  ['block.heading', ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']]
] as const

function classifyBlocks(pass: ClassificationPass) {
  if (pass.before === pass.after) return

  for (const [tag, names] of blocks) {
    if (
      names.some(
        name =>
          pass.before.includes('<' + name) || pass.after.includes('<' + name)
      )
    ) {
      pass.rewriteBoth(tag, value => withoutElements(value, names))
    }
  }
}

export function classifyHtml(
  pass: ClassificationPass,
  knownMask?: bigint
): Classification | undefined {
  // A complete spelling match takes precedence over partial link and math edits.
  if (knownMask !== undefined && knownMask & spellingBit) {
    return { tags: ['html.serialization'], complete: true }
  }

  const whitespaceOnly =
    withoutWhitespace(pass.before) === withoutWhitespace(pass.after)
  if (knownMask === undefined || whitespaceOnly) {
    const left = normalizeHtmlSerialization(pass.before)
    const right = normalizeHtmlSerialization(pass.after)
    if (pass.before !== pass.after && left !== undefined && left === right) {
      return { tags: ['html.serialization'], complete: true }
    }

    if (whitespaceOnly) pass.apply('html.serialization', left, right)
  }

  classifyStamps(pass)
  if (!whitespaceOnly) {
    classifyCodeLanguage(pass)
    classifyImages(pass)
    if (pass.inline) classifyInlineContent(pass)

    classifyLinks(pass)
    classifyDiagnostics(pass)
    classifyRenderedMarkdown(pass)
    classifyBlocks(pass)
  }

  if (pass.inline) {
    pass.rewriteBoth('text.inline_spacing', value =>
      rewritePlainText(value, withoutWhitespace)
    )
  }
}
