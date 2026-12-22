import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'

import type { EditorReferences } from '../../types.js'
import { documentAnalysisResult } from '../markdown/analysis.js'
import { getMarkdownServices, refreshMarkdown } from '../markdown/services.js'
import { contentToParts } from './document.js'
import { inputLifecycleKey, inputLifecycleMetadata } from './lifecycle.js'

export const createReferenceNormalizationExtension = <R>(
  normalize: NonNullable<EditorReferences<R>['normalize']>
) =>
  Extension.create({
    name: 'referenceNormalization',

    addProseMirrorPlugins() {
      return [
        new Plugin({
          appendTransaction: (transactions, _oldState, state) => {
            if (inputLifecycleKey.getState(state)?.composing) return null

            if (
              !transactions.some(
                tr =>
                  tr.docChanged ||
                  inputLifecycleMetadata.get(tr)?.composing === false ||
                  refreshMarkdown.get(tr)
              )
            ) {
              return null
            }

            const parts = contentToParts<R>(state.doc)
            if (!parts.some(part => part.type === 'reference')) return null

            const services = getMarkdownServices(state)
            const result =
              services && documentAnalysisResult(state.doc, services.analyze)

            if (result?.status === 'failed') return null

            const normalized = normalize(parts, result?.value)

            const replacements = new Map<number, string>()

            for (const { index, text } of normalized) {
              if (
                !Number.isSafeInteger(index) ||
                parts[index]?.type !== 'reference' ||
                typeof text !== 'string' ||
                replacements.has(index)
              ) {
                throw new TypeError('Invalid reference replacement plan')
              }

              replacements.set(index, text)
            }

            const tr = state.tr
            let index = 0

            state.doc.descendants((node, pos) => {
              if (!node.isInline) return

              const text = replacements.get(index++)
              if (text === undefined) return

              const from = tr.mapping.map(pos)
              const to = tr.mapping.map(pos + node.nodeSize)

              if (text) {
                tr.replaceWith(from, to, state.schema.text(text))
              } else {
                tr.delete(from, to)
              }
            })

            return tr.docChanged ? tr : null
          }
        })
      ]
    }
  })
