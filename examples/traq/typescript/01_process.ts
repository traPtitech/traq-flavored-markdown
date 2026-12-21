import { createRuntime, v1 } from '@traq-flavored-markdown/traq'

const origin = 'https://q.example.test'
const source = `**Release notes**\n\n${origin}/files/00000000-0000-0000-0000-000000000001`
using runtime = await createRuntime()

const parser = runtime.createParser(v1)

const extractor = runtime.createMessageExtractor({ origin })
const renderer = runtime.createPlainTextRenderer({ origin })

const result = parser.process(source, {
  extraction: extractor.extract,
  plainText: renderer.render,
  nodeCount: doc => doc.nodeCount
})
console.log('Attachments:', result.extraction.attachments)
console.log('Plain text:', result.plainText)
console.log('Node count:', result.nodeCount)
