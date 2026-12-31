import exported from '../../../tests/fixtures/contract-schema.json' with { type: 'json' }
import { parseSchema } from '../model/read-schema.ts'

export const settings = parseSchema(exported.request, '$.request')
