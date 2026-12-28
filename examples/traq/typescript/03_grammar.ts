import { ast, createRuntime, minimal, v1 } from '@traq-flavored-markdown/traq'
import {
  commonmark,
  extensions,
  traq
} from '@traq-flavored-markdown/traq/syntax'

using runtime = await createRuntime()

const { pluginExports } = runtime.capabilities.catalog
const plugins = pluginExports.map(({ group, member }) => `${group}/${member}`)
console.log('Plugins provided by this Wasm:', plugins.join(', '))

const spoiler = traq.spoiler({ delimiter: '!!' })

for (const [label, selection, source] of [
  ['traQ v1', v1, '$x^2$'],
  ['traQ v1 without math', v1.without(extensions.math), '$x^2$'],
  ['Core with math', minimal.with(extensions.math), '$x^2$'],
  ['Core with emphasis', minimal.with(commonmark.emphasis), '**hello**'],
  ['Core with spoilers', minimal.with(spoiler), '!!secret!!']
] as const) {
  using grammar = runtime.compile(selection)
  using parser = grammar.withOutput(ast)
  console.log(`${label}:`, parser.parseInline(source).children[0]?.kind)
}
