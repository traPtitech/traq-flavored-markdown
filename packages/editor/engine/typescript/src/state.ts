import type {
  MarkdownServices as CoreMarkdownServices,
  ProjectedRange,
  TextProjection
} from '@traq-flavored-markdown/editor-core'

export type DocumentKey = string | number

export interface EditorDocumentInput {
  readonly key?: DocumentKey | undefined
  readonly source: string
}

export type MarkdownServices = CoreMarkdownServices<HTMLElement>

export type EditorAnalysisState =
  | { readonly status: 'unavailable' }
  | { readonly status: 'pending' }
  | {
      readonly status: 'ready'
      readonly value: ReturnType<MarkdownServices['analyze']>
    }
  | { readonly status: 'failed'; readonly error: unknown; retry(): boolean }

export interface EditorDocument<R = never> extends TextProjection<R> {
  readonly key: DocumentKey | undefined
  readonly deferredReferences?: { readonly cause: unknown }
}

export interface EditorSelection extends ProjectedRange {
  readonly anchor: number
  readonly head: number
}

export interface EditorSnapshot<R = never> {
  readonly document: EditorDocument<R>
  readonly selection: EditorSelection
}

export interface EditorChange<R = never> {
  readonly previous: EditorSnapshot<R>
  readonly current: EditorSnapshot<R>
  readonly origin: 'input' | 'external' | 'edit' | 'history' | 'paste'
}
