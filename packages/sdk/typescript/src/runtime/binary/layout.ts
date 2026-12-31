import { payloadRecordReader } from '@traq-flavored-markdown/core/spi'
import { object } from '@traq-flavored-markdown/core/validation'

import { maxLayoutKinds } from '../../generated/frame.js'
import { compileNamedFields } from './fields.js'
import { invalid } from './io.js'

export function compileLayout(layout: unknown, sourceText?: unknown) {
  if (!Array.isArray(layout) || layout.length > maxLayoutKinds) return invalid()
  const { ids, fields: kinds } = compileNamedFields(layout)
  if (sourceText === undefined) return { ids, kinds }

  if (!object(sourceText)) return invalid()
  const { kind, field } = sourceText
  if (typeof kind !== 'string' || typeof field !== 'string') return invalid()

  const id = ids.get(kind)
  if (id === undefined || kinds[id]!.codec.sourceTextField !== field) {
    return invalid()
  }

  return {
    ids,
    kinds,
    sourceText: {
      kind,
      field,
      read: payloadRecordReader<string>([{ name: field, read: value => value }])
    }
  }
}

export type Layout = ReturnType<typeof compileLayout>
