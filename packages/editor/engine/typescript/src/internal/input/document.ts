import type { Editor, JSONContent } from '@tiptap/core'
import type { Fragment, Node as ProseMirrorNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import {
  type StoredPart,
  type TextProjection,
  assertEditorRange,
  createTextProjection
} from '@traq-flavored-markdown/editor-core'

import type { InputPart, ReferenceCodec, ReferenceMatch } from '../../types.js'
import { refreshMarkdown } from '../markdown/services.js'
import { dispatchEdit } from './history.js'
import { inputLifecycleKey, inputLifecycleMetadata } from './lifecycle.js'
import {
  DeferredReferences,
  StoredReference,
  readReferenceAttrs
} from './referenceAttrs.js'

export const partsToInlineContent = <R>(
  parts: readonly InputPart<R>[],
  codec: ReferenceCodec<R> | undefined
): JSONContent[] =>
  parts.flatMap<JSONContent>(part => {
    if (part.type === 'text') {
      return part.text ? [{ type: 'text', text: part.text }] : []
    }

    if (!codec) throw new TypeError('Missing reference codec')

    const source = part.originalSource ?? codec.encode(part.reference)
    if (typeof source !== 'string' || !source) {
      throw new TypeError('Expected a nonempty encoded reference')
    }

    return [
      {
        type: 'reference',
        attrs: {
          reference: new StoredReference(source, part.reference)
        }
      }
    ]
  })

export const partsToContent = <R>(
  parts: readonly InputPart<R>[],
  codec: ReferenceCodec<R>,
  deferredReferences: DeferredReferences | null = null
): JSONContent => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { deferredReferences },
      content: partsToInlineContent(parts, codec)
    }
  ]
})

export function scanInput<R>(source: string, codec: ReferenceCodec<R>) {
  const result = codec.scan(source)
  if ('deferred' in result) return result

  const matches: ReferenceMatch<R>[] = []
  let offset = 0

  for (const match of result) {
    assertEditorRange(source, match)
    const { from, to, reference } = match

    if (from < offset || from === to) {
      throw new RangeError('Expected ordered, nonempty reference ranges')
    }

    matches.push({ from, to, reference })
    offset = to
  }

  return matches
}

export function sourceToContent<R>(source: string, codec: ReferenceCodec<R>) {
  const matches = scanInput(source, codec)

  if ('deferred' in matches) {
    return partsToContent(
      [{ type: 'text', text: source }],
      codec,
      new DeferredReferences(matches.cause)
    )
  }

  const parts: InputPart<R>[] = []
  let offset = 0

  for (const { from, to, reference } of matches) {
    if (offset < from) {
      parts.push({ type: 'text', text: source.slice(offset, from) })
    }

    parts.push({
      type: 'reference',
      reference,
      originalSource: source.slice(from, to)
    })

    offset = to
  }

  if (offset < source.length) {
    parts.push({ type: 'text', text: source.slice(offset) })
  }

  return partsToContent(parts, codec)
}

export const contentToParts = <R = unknown>(
  doc: ProseMirrorNode | Fragment
): StoredPart<R>[] => {
  const parts: StoredPart<R>[] = []

  doc.descendants(node => {
    if (node.isText) {
      parts.push({ type: 'text', text: node.text ?? '' })
    } else if (node.type.name === 'reference') {
      parts.push({
        type: 'reference',
        ...readReferenceAttrs<R>(node)
      })
    }
  })

  return parts
}

// ProseMirror nodes are immutable. Selection changes and undo can reuse this projection.
const projections = new WeakMap<ProseMirrorNode, TextProjection<unknown>>()

export function documentProjection<R = unknown>(
  doc: ProseMirrorNode
): TextProjection<R> {
  let projection = projections.get(doc)

  if (!projection) {
    projection = createTextProjection(contentToParts(doc))
    projections.set(doc, projection)
  }

  return projection as TextProjection<R>
}

export const prepareInputDocument = (editor: Editor, content: JSONContent) => {
  const doc = editor.schema.nodeFromJSON(content)
  doc.check()

  const state = EditorState.create({ doc, plugins: editor.state.plugins })
  const transaction = inputLifecycleMetadata.set(state.tr, {
    ...inputLifecycleKey.getState(editor.state),
    composing: false
  })

  // Normalize before publishing the new document or touching the old history.
  return state.apply(
    refreshMarkdown.set(transaction, true).setMeta('addToHistory', false)
  )
}

export const replaceInputDocument = <R>(
  editor: Editor,
  source: string,
  codec: ReferenceCodec<R>
) => {
  const { state } = editor
  if (source === documentProjection(state.doc).source) return false

  const next = editor.schema.nodeFromJSON(sourceToContent(source, codec))
  // A host codec can reenter the editor while scanning the replacement.
  if (editor.isDestroyed || editor.state !== state) return false

  const from = state.doc.content.findDiffStart(next.content)
  const end = state.doc.content.findDiffEnd(next.content)
  if (from === null || !end) return false

  const overlap = from - Math.min(end.a, end.b)
  const to = end.a + Math.max(0, overlap)
  const nextTo = end.b + Math.max(0, overlap)

  const transaction = state.tr.replaceWith(
    from,
    to,
    next.slice(from, nextTo).content
  )

  return dispatchEdit(editor, transaction.setMeta('preventUpdate', true))
}
