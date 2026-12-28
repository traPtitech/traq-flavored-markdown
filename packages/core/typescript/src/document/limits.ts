import { DocumentValidationError } from '../errors.js'
import { documentField, plainRecord } from './input.js'

export interface DocumentLimits {
  sourceBytes: number
  payloadBytes: number
  nodes: number
  depth: number
}

export function readDocumentLimits(
  limits: Readonly<DocumentLimits>
): DocumentLimits {
  plainRecord(limits, '$.limits', [
    'sourceBytes',
    'payloadBytes',
    'nodes',
    'depth'
  ])

  const limit = (name: keyof DocumentLimits) => {
    const value = documentField(limits, name, '$.limits')

    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0
    ) {
      throw new DocumentValidationError(
        'Document limits must be finite nonnegative integers',
        { path: '$.limits.' + name }
      )
    }

    return value
  }

  return {
    sourceBytes: limit('sourceBytes'),
    payloadBytes: limit('payloadBytes'),
    nodes: limit('nodes'),
    depth: limit('depth')
  }
}
