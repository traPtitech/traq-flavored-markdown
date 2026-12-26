import { createTraqReferences } from '@traq-flavored-markdown/editor-traq'

const references = createTraqReferences({
  parser: {
    parse() {
      throw new Error('Encoding a reference should not need a parser')
    }
  }
})

const user = { type: 'user', id: 'a', label: '@A' } as const
const encoded = references.codec.encode(user)

if (references.label(user) !== '@A' || !encoded.includes('"raw":"@A"')) {
  throw new Error('Expected a traQ user reference with the original label')
}
