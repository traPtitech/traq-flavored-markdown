import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)

const document = parser.parse('# Heading')
if (document.children.length !== 1) {
  throw new Error('Expected one block from the bundled parser')
}
