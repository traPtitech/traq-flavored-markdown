import type { DocumentLimits } from '../model/manifest.ts'
import { block, lines, sourceFile } from './source.ts'

export function kotlinLimits(limits: DocumentLimits) {
  return sourceFile(
    lines(
      '// Generated from Rust AST validation defaults. Do not edit.',
      'package jp.traq.markdown.core'
    ),
    `val documentLimits = DocumentLimits(sourceBytes = ${limits.sourceBytes}, payloadBytes = ${limits.payloadBytes}, nodes = ${limits.nodes}, depth = ${limits.depth})`
  )
}

export function tsLimits(limits: DocumentLimits) {
  return sourceFile(
    lines(
      '// Generated from Rust AST validation defaults. Do not edit.',
      `export const documentLimits = Object.freeze(${JSON.stringify(limits)} as const)`
    )
  )
}

export function goLimits(limits: DocumentLimits) {
  return sourceFile(
    lines(
      '// Code generated from Rust AST validation defaults. DO NOT EDIT.',
      'package ast'
    ),
    block(
      'const (',
      lines(
        `maxSourceBytes = ${limits.sourceBytes}`,
        `maxPayloadBytes = ${limits.payloadBytes}`,
        `maxDocumentNodes = ${limits.nodes}`,
        `maxDocumentDepth = ${limits.depth}`
      ),
      ')'
    )
  )
}
