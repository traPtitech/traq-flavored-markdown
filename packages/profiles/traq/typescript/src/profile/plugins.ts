import { validateLink as defaultLinkPolicy } from '@traq-flavored-markdown/core/html'
import { createHtmlPlugin as createCommonMark } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createHtmlPlugin as createExtensions } from '@traq-flavored-markdown/plugin-extensions/renderer'
import { createHtmlPlugin as createTraq } from '@traq-flavored-markdown/plugin-traq/renderer'

import { resourceLabels } from '../messages/labels.js'
import { names } from '../nodes.js'
import { createCondensedPlugin } from '../views/condensed.js'
import { createSpacingPlugin } from '../views/spacing.js'
import { imagePolicy } from './image-policy.js'
import type {
  CondensedMathRenderer,
  MathRenderer,
  PresentationOptions
} from './options.js'

const defaultLinkAttributes = {
  target: '_blank',
  rel: 'nofollow noopener noreferrer'
}

function condensedMath(
  render: MathRenderer | undefined,
  renderCondensed: CondensedMathRenderer | undefined
): MathRenderer | undefined {
  if (renderCondensed) return (tex, _display, ctx) => renderCondensed(tex, ctx)
  if (render) return (tex, _display, ctx) => render(tex, false, ctx)
}

export function createProfile({
  code,
  images,
  labels,
  links,
  math,
  presentation,
  references,
  stamps
}: PresentationOptions) {
  const validateLink = links?.validate ?? defaultLinkPolicy
  const imageLinkLabel = labels?.image ?? resourceLabels.image
  const xhtmlOut = presentation?.xhtmlOut ?? false
  const renderMath = math?.render

  const shared = [
    createCommonMark({
      validateLink,
      linkAttributes: links?.attributes ?? defaultLinkAttributes,
      validateImage: imagePolicy(images),
      imageLinkLabel,
      breaks: presentation?.breaks ?? true,
      rawHtml: presentation?.rawHtml,
      xhtmlOut,
      highlight: code?.highlight,
      isBlockSpacing: node => node.kind === names.BlankLine
    }),
    createTraq({
      validateLink,
      resolveReference: references?.resolve,
      resolveStamp: stamps?.resolve,
      validateStampImage: stamps?.validateUrl,
      xhtmlOut
    })
  ]

  const standard = [
    ...shared,
    createExtensions({ math: renderMath }),
    createSpacingPlugin(xhtmlOut)
  ]

  function forMessages() {
    const condensed = [
      ...shared,
      createExtensions({
        math: condensedMath(renderMath, math?.renderCondensed)
      }),
      createCondensedPlugin({
        validateLink,
        imageLinkLabel,
        linkAttributes: { 'data-is-image': true }
      })
    ]

    return {
      standard,
      condensed,
      policy: {
        validateLink,
        labels: {
          file: labels?.file ?? resourceLabels.file,
          message: labels?.message ?? resourceLabels.message
        }
      }
    }
  }

  return { standard, forMessages }
}
