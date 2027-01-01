import { Extension, Node, extensions } from '@tiptap/core'
import type {
  EditorReferences,
  ReferenceCodec
} from '@traq-flavored-markdown/editor-core'

import type { EditorMountOptions } from '../lifecycle.js'
import { compositionSafeShortcuts } from './input/composition.js'
import { inputHistoryExtension } from './input/history.js'
import { inputLifecycleExtension } from './input/lifecycle.js'
import { referenceNode } from './input/referenceNode.js'
import { createReferenceNormalizationExtension } from './input/referenceNormalization.js'
import { asSingleLine, singleLinePlugin } from './input/singleLine.js'
import { verticalCaretPlugin } from './input/verticalCaret.js'
import { markdownExtension } from './markdown/extension.js'
import {
  type MarkdownServices,
  markdownServicesPlugin
} from './markdown/services.js'

export const inputExtensions = <R>({
  codec,
  label,
  mountReference,
  editText,
  singleLine = false,
  isComposing,
  undoPending,
  markdown,
  normalize
}: {
  codec?: ReferenceCodec<R>
  label: (reference: R) => string
  mountReference?: EditorMountOptions<R>['mountReference']
  editText?: (reference: R) => string
  singleLine?: boolean
  isComposing?: () => boolean
  undoPending?: () => boolean
  markdown?: MarkdownServices | (() => MarkdownServices)

  normalize?: EditorReferences<R>['normalize']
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
    addAttributes: () => ({
      deferredReferences: { default: null, rendered: false }
    }),
    parseHTML: () => [{ tag: 'p' }],
    renderHTML: () => ['p', 0]
  }),
  Node.create({ name: 'text', group: 'inline' }),
  referenceNode(
    label,
    isComposing,
    singleLine ? value => asSingleLine((editText ?? label)(value)) : editText,
    mountReference
  ),
  singleLine
    ? Extension.create({
        name: 'singleLine',
        addProseMirrorPlugins: () => [singleLinePlugin()]
      })
    : Extension.create({
        name: 'verticalCaret',
        addProseMirrorPlugins: () => [verticalCaretPlugin()]
      }),
  inputHistoryExtension(isComposing, undoPending),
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
  ...(codec || normalize
    ? [createReferenceNormalizationExtension(codec, normalize)]
    : [])
]
