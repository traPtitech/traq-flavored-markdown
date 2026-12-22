import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { names } from '@traq-flavored-markdown/traq/nodes'

using runtime = await createRuntime()

using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)
const parsed = parser.parse('# Hello\n\n:wave:')

for (const block of parsed.children) {
  console.log(`${block.kind}: ${parsed.source.slice(block.span)}`)
}

const inline = parser.parseInline('$x^2$')

for (const node of inline.children) {
  if (node.kind === names.InlineMath) {
    console.log(`Inline math TeX: ${node.data.tex}`)
  }
}
