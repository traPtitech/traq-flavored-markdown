import { ast, createRuntime, grammarOf, v1 } from '@traq-flavored-markdown/traq'
import { commonmark, extensions } from '@traq-flavored-markdown/traq/syntax'

using runtime = await createRuntime()

const { pluginExports } = runtime.capabilities.catalog
const plugins = pluginExports.map(({ group, member }) => `${group}/${member}`)
console.log('Plugins provided by this Wasm:', plugins.join(', '))

using standardGrammar = runtime.compile(v1)
using withoutMathGrammar = runtime.compile(v1.without(extensions.math))
using commonmarkWithMathGrammar = runtime.compile(
  grammarOf(commonmark.core, extensions.math)
)
using standard = standardGrammar.withOutput(ast)
using withoutMath = withoutMathGrammar.withOutput(ast)
using commonmarkWithMath = commonmarkWithMathGrammar.withOutput(ast)

const source = '$x^2$'

for (const [label, parser] of [
  ['traQ v1', standard],
  ['traQ v1 without math', withoutMath],
  ['CommonMark with math', commonmarkWithMath]
] as const) {
  console.log(`${label}:`, parser.parseInline(source).children[0]?.kind)
}
