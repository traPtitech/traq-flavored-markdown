import { Extension, Node, extensions } from '@tiptap/core'

import type { InputPart, MarkdownServices, ReferenceCodec } from '../types.js'
import { compositionSafeShortcuts } from './input/composition.js'
import { inputHistoryExtension } from './input/history.js'
import { inputLifecycleExtension } from './input/lifecycle.js'
import { referenceNode } from './input/referenceNode.js'
import { referenceNormalizationExtension } from './input/referenceNormalization.js'
import { verticalCaretPlugin } from './input/verticalCaret.js'
import { markdownExtension } from './markdown/extension.js'
import { markdownServicesPlugin } from './markdown/services.js'

export type { ReferenceInputHandle } from '../types.js'
export { partsToContent, contentToParts } from './input/document.js'

export const inputExtensions = <R>({
  label,
  editText,
  singleLine = false,
  isComposing,
  markdown,
  normalize
}: {
  label: (reference: R) => string
  editText?: (reference: R) => string
  singleLine?: boolean
  isComposing?: () => boolean
  markdown?: MarkdownServices

  normalize?: ReferenceCodec<R>['normalize']
}) => [
  extensions.Keymap.extend({
    addKeyboardShortcuts() {
      return compositionSafeShortcuts(this.parent?.() ?? {}, isComposing)
    }
  }),
  Node.create({ name: 'doc', topNode: true, content: 'paragraph' }),
  Node.create({
    name: 'paragraph',
    content: 'inline*',
    group: 'block',
    code: true,
    whitespace: 'pre',
    parseHTML: () => [{ tag: 'p' }],
    renderHTML: () => ['p', 0]
  }),
  Node.create({ name: 'text', group: 'inline' }),
  referenceNode(label, isComposing, editText),
  ...(!singleLine
    ? [
        Extension.create({
          name: 'verticalCaret',
          addProseMirrorPlugins: () => [verticalCaretPlugin()]
        })
      ]
    : []),
  inputHistoryExtension(isComposing),
  inputLifecycleExtension,
  ...(markdown
    ? [
        Extension.create({
          name: 'markdownServices',
          priority: 1000,
          addProseMirrorPlugins: () => [markdownServicesPlugin(markdown)]
        })
      ]
    : []),
  ...(!singleLine && markdown ? [markdownExtension] : []),
  ...(normalize
    ? [
        referenceNormalizationExtension.configure({
          normalize: (parts, analysis) =>
            normalize(parts as InputPart<R>[], analysis)
        })
      ]
    : [])
]
