import { Grammar, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { commonmark, extensions } from '@traq-flavored-markdown/traq/syntax'

using runtime = await createRuntime()

const { pluginExports } = runtime.capabilities.catalog
const plugins = pluginExports.map(({ group, member }) => `${group}/${member}`)
console.log('Plugins provided by this Wasm:', plugins.join(', '))

const standard = runtime.createParser(v1)
const withoutMath = runtime.createParser(v1.withoutPlugin(extensions.math))
const commonmarkWithMath = runtime.createParser(
  new Grammar().withPlugin(commonmark.core).withPlugin(extensions.math)
)

const source = '$x^2$'

for (const [label, parser] of [
  ['traQ v1', standard],
  ['traQ v1 without math', withoutMath],
  ['CommonMark with math', commonmarkWithMath]
] as const) {
  console.log(`${label}:`, parser.parseInline(source).children[0]?.kind)
}
