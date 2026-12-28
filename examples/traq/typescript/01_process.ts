import {
  ast,
  combine,
  createRuntime,
  extractMessage,
  plainText,
  v1
} from '@traq-flavored-markdown/traq'

const origin = 'https://q.example.test'
const source = `**Release notes**\n\n${origin}/files/00000000-0000-0000-0000-000000000001`
const text = plainText({ origin })
const output = combine({
  text,
  length: text.map(value => value.length),
  extraction: extractMessage({ origin }),
  nodeCount: ast.map(doc => doc.nodeCount)
})

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(output)
const result = parser.parse(source)
console.log('Attachments:', result.extraction.attachments)
console.log('Plain text:', result.text)
console.log('UTF-16 length:', result.length)
console.log('Node count:', result.nodeCount)

using reader = grammar.withOutput(ast.withSyntax())
const document = reader.parseInline('**Draft title**')
using processor = runtime.prepare(output)
console.log('From an existing document:', processor.process(document).text)
