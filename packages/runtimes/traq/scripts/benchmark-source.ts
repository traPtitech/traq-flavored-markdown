import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq/node'

import { measure } from './measure.ts'

using runtime = await createRuntime()
using grammar = runtime.compile(v1)
using parser = grammar.withOutput(ast)

for (const [name, source, iterations] of [
  ['short', 'hello', 200],
  ['japanese', '日'.repeat(21840), 5],
  ['emoji', '😀'.repeat(4096), 8],
  ['nodes', '**abc** '.repeat(150), 5]
] as const) {
  measure(name, iterations, () => parser.parse(source).source.byteLength)
}
