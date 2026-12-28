import type { Node } from '@tiptap/pm/model'

import type { ProjectedInputAnalysis } from '../../projection.js'
import { documentProjection } from '../input/document.js'
import type { MarkdownServices } from './services.js'

type DocumentAnalysis = {
  result?:
    | { status: 'ready'; value: ProjectedInputAnalysis }
    | { status: 'failed'; error: unknown }
  probe?: ProjectedInputAnalysis
}

type Analyzer = MarkdownServices['analyze']
const analyzers = new WeakMap<Analyzer, WeakMap<Node, DocumentAnalysis>>()

const documentAnalysis = (doc: Node, analyze: Analyzer) => {
  let documents = analyzers.get(analyze)

  if (!documents) {
    documents = new WeakMap()
    analyzers.set(analyze, documents)
  }

  let cached = documents.get(doc)

  if (!cached) {
    cached = {}
    documents.set(doc, cached)
  }

  return cached
}

export const documentAnalysisResult = (doc: Node, analyze: Analyzer) => {
  const cached = documentAnalysis(doc, analyze)
  if (cached.result) return cached.result

  try {
    cached.result = {
      status: 'ready',
      value: analyze(documentProjection(doc).projectedText)
    }
  } catch (error) {
    cached.result = { status: 'failed', error }
  }

  return cached.result
}

export const resetDocumentAnalysis = (doc: Node, analyze: Analyzer) => {
  analyzers.get(analyze)?.delete(doc)
}

export const currentAnalysisFailure = (doc: Node, analyze: Analyzer) => {
  const result = analyzers.get(analyze)?.get(doc)?.result
  return result?.status === 'failed' ? result : undefined
}

export const analyzeEditorDocument = (doc: Node, analyze: Analyzer) => {
  const result = documentAnalysisResult(doc, analyze)
  if (result.status === 'failed') throw result.error

  return result.value
}

export const analyzeEditorProbe = (
  doc: Node,
  source: string,
  analyze: Analyzer
) => {
  const cached = documentAnalysis(doc, analyze)

  if (source === documentProjection(doc).projectedText) {
    return analyzeEditorDocument(doc, analyze)
  }

  if (source === cached.probe?.source) return cached.probe

  return (cached.probe = analyze(source))
}
