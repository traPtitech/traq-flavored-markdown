import exported from '../../../tests/fixtures/contract-schema.json' with { type: 'json' }
import { parsePayloadLayout } from '../model/binary.ts'
import { parseNodeManifest } from '../model/nodes.ts'
import { parseSchema } from '../model/read-schema.ts'
import { documentFormat } from './document-format.ts'

export const settings = parseSchema(exported.request, '$.request')

export const { nodes } = parseNodeManifest(exported.document)
export const payloadLayout = parsePayloadLayout(
  exported.document.payloadLayout,
  nodes,
  documentFormat
)
