import { Extension } from '@tiptap/core'
import { type EditorState, Plugin, type Transaction } from '@tiptap/pm/state'
import type {
  EditorReferences,
  ReferenceCodec
} from '@traq-flavored-markdown/editor-core'

import { documentAnalysisResult } from '../markdown/analysis.js'
import { getMarkdownServices, refreshMarkdown } from '../markdown/services.js'
import { documentProjection, scanInput } from './document.js'
import { changeOrigin } from './history.js'
import { inputLifecycleKey, inputLifecycleMetadata } from './lifecycle.js'
import { StoredReference, readReferenceAttrs } from './referenceAttrs.js'

function recoverReferences<R>(state: EditorState, codec: ReferenceCodec<R>) {
  // Scan the full spelling for Markdown context, preserving any chips inserted meanwhile.
  let source = ''
  const runs: { from: number; to: number; pos: number }[] = []

  state.doc.descendants((node, pos) => {
    if (node.isText) {
      const from = source.length
      source += node.text
      runs.push({ from, to: source.length, pos })
    } else if (node.type.name === 'reference') {
      source += readReferenceAttrs(node).originalSource
    }
  })

  const matches = scanInput(source, codec)
  if ('deferred' in matches) return null

  // Reverse order keeps each position valid. Appending joins the triggering history event.
  const tr = state.tr.setNodeAttribute(0, 'deferredReferences', null)

  for (const { from, to, reference } of matches.reverse()) {
    let run = runs.at(-1)

    while (run && from < run.from) {
      runs.pop()
      run = runs.at(-1)
    }

    if (!run || to > run.to) continue

    const start = run.pos + from - run.from
    const node = state.schema.node('reference', {
      reference: new StoredReference(source.slice(from, to), reference)
    })

    tr.replaceWith(start, start + (to - from), node)
  }

  return tr
}

// External replacements already scanned the source. History restores the original scan state.
const needsScan = (transaction: Transaction) => {
  if (!transaction.docChanged) return false

  const origin = changeOrigin(transaction)
  return origin !== 'external' && origin !== 'history'
}

const deferredReferencesPlugin = <R>(codec: ReferenceCodec<R>) =>
  new Plugin<boolean>({
    state: {
      init: () => false,
      apply(tr, changedDuringComposition, _previous, state) {
        return (
          !!inputLifecycleKey.getState(state)?.composing &&
          (changedDuringComposition || needsScan(tr))
        )
      }
    },
    appendTransaction(transactions, previous, state) {
      if (
        !state.doc.firstChild?.attrs.deferredReferences ||
        inputLifecycleKey.getState(state)?.composing ||
        (!this.getState(previous) && !transactions.some(needsScan))
      ) {
        return null
      }

      return recoverReferences(state, codec)
    }
  })

export const createReferenceNormalizationExtension = <R>(
  codec: ReferenceCodec<R> | undefined,
  normalize: EditorReferences<R>['normalize']
) =>
  Extension.create({
    name: 'referenceNormalization',

    addProseMirrorPlugins() {
      const scans = codec ? [deferredReferencesPlugin(codec)] : []
      if (!normalize) return scans

      return [
        ...scans,
        new Plugin({
          appendTransaction: (transactions, _oldState, state) => {
            if (
              inputLifecycleKey.getState(state)?.composing ||
              state.doc.firstChild?.attrs.deferredReferences
            ) {
              return null
            }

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

            const { parts } = documentProjection<R>(state.doc)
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
