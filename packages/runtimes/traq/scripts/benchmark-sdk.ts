import { v1 } from '@traq-flavored-markdown/profile-traq'
import { schema } from '@traq-flavored-markdown/profile-traq/nodes'
import { createAst, createRuntime } from '@traq-flavored-markdown/sdk/spi'

import { measure } from './measure.ts'

const source =
  '## 日😀\n\n> **bold** and [link](https://example.com) :stamp:\n\n- a\n- b\n\n'.repeat(
    40
  )

const wasm = await Bun.file(
  new URL('../go/parser.wasm', import.meta.url)
).bytes()
using runtime = await createRuntime(wasm, schema)
using grammar = runtime.compile(v1)
const ast = createAst(schema)
using parser = grammar.withOutput(ast)
using syntaxParser = grammar.withOutput(ast.withSyntax())

const sampling = { warmup: 15, samples: 5 }

console.log('Wasm bytes', wasm.length)
measure('SDK AST', 50, () => parser.parse(source).source.byteLength, sampling)
measure(
  'SDK with syntax',
  50,
  () => syntaxParser.parse(source).source.byteLength,
  sampling
)
