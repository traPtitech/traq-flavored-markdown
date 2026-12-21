import { createRuntime, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()

const parser = runtime.createParser(v1)
const parsed = parser.parseInlineWithSyntax('**こんにちは**')
const [strong] = parsed.document.children
if (!strong) throw new Error('Expected a strong emphasis node')

const facts = parsed.syntaxFor(strong).source
if (!facts) throw new Error('Expected source facts for strong emphasis')

const source = parsed.document.source
console.log(
  'Content:',
  facts.content.map(span => source.slice(span))
)

for (const marker of facts.markers) {
  console.log(
    marker.kind,
    marker.spans.map(span => source.slice(span))
  )
}
