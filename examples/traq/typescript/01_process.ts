import { ast, combine, createRuntime, v1 } from '@traq-flavored-markdown/traq'

const origin = 'https://q.example.test'
const source = `**Release notes**\n\n${origin}/files/00000000-0000-0000-0000-000000000001`
using runtime = await createRuntime()

const extractor = runtime.createMessageExtractor({ origin })
const renderer = runtime.createPlainTextRenderer({ origin })
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(
  combine({
    extraction: extractor,
    plainText: renderer,
    nodeCount: ast.map(doc => doc.nodeCount)
  })
)
const result = parser.parse(source)
console.log('Attachments:', result.extraction.attachments)
console.log('Plain text:', result.plainText)
console.log('Node count:', result.nodeCount)
