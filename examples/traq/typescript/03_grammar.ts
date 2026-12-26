import { ast, createRuntime, grammarOf, v1 } from '@traq-flavored-markdown/traq'
import { commonmark, extensions } from '@traq-flavored-markdown/traq/syntax'

using runtime = await createRuntime()

const { pluginExports } = runtime.capabilities.catalog
const plugins = pluginExports.map(({ group, member }) => `${group}/${member}`)
console.log('Plugins provided by this Wasm:', plugins.join(', '))

using standardGrammar = runtime.compile(v1)
using withoutMathGrammar = runtime.compile(v1.without(extensions.math))
const core = grammarOf(commonmark.core)
using mathGrammar = runtime.compile(core.with(extensions.math))
using emphasisGrammar = runtime.compile(core.with(commonmark.emphasis))
using standard = standardGrammar.withOutput(ast)
using withoutMath = withoutMathGrammar.withOutput(ast)
using withMath = mathGrammar.withOutput(ast)
using withEmphasis = emphasisGrammar.withOutput(ast)

for (const [label, parser, source] of [
  ['traQ v1', standard, '$x^2$'],
  ['traQ v1 without math', withoutMath, '$x^2$'],
  ['Core with math', withMath, '$x^2$'],
  ['Core with emphasis', withEmphasis, '**hello**']
] as const) {
  console.log(`${label}:`, parser.parseInline(source).children[0]?.kind)
}
