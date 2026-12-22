import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()

using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast.withSyntax())
const parsed = parser.parseInline('**こんにちは**')
const [strong] = parsed.children
if (!strong) throw new Error('Expected a strong emphasis node')

const facts = parsed.syntaxFor(strong)
if (!facts) throw new Error('Expected source facts for strong emphasis')

const source = parsed.source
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
